package app

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"path"
	"strings"

	"golang.org/x/image/webp"

	"yingce/backend/internal/model"
)

// 宠物包与 Codex 宠物格式一致：根目录 pet.json + 8 列精灵图 WebP。
const (
	PetPackageMaxBytes int64  = 32 << 20
	petResourceKind           = "pet"
	petMaxExpanded     uint64 = 64 << 20
	petMaxFileBytes    int64  = 8 << 20
	petManifestBytes   int64  = 256 << 10
	petMaxEntries             = 16
	petSpriteColumns          = 8
	petSpriteWidth            = 1536
	petSpriteV1Height         = 1872
	petSpriteV2Height         = 2288
)

type PetManifest struct {
	ID                  string         `json:"id"`
	DisplayName         string         `json:"displayName"`
	Description         string         `json:"description"`
	SpriteVersionNumber int            `json:"spriteVersionNumber"`
	SpritesheetPath     string         `json:"spritesheetPath"`
	FrameMs             int            `json:"frameMs"`
	StateRows           map[string]int `json:"stateRows"`
	Author              string         `json:"author"`
	AuthorURL           string         `json:"authorUrl"`
	License             string         `json:"license"`
	LicenseURL          string         `json:"licenseUrl"`
	SourceURL           string         `json:"sourceUrl"`
}

type PetPackageImport struct {
	ResourceID string      `json:"resourceId"`
	Manifest   PetManifest `json:"manifest"`
}

func validPetFileName(name string) bool {
	return name != "" && len(name) <= 128 && path.Clean(name) == name && !path.IsAbs(name) &&
		!strings.ContainsAny(name, "\\:%?#") && strings.IndexFunc(name, func(r rune) bool { return r < 0x20 || r == 0x7f }) == -1
}

func readPetZipFile(file *zip.File, maxBytes int64) ([]byte, error) {
	if file.UncompressedSize64 > uint64(maxBytes) {
		return nil, BadAuthRequest("宠物包文件超过大小限制")
	}
	reader, err := file.Open()
	if err != nil {
		return nil, BadAuthRequest("宠物包文件损坏")
	}
	defer reader.Close()
	data, err := io.ReadAll(io.LimitReader(reader, maxBytes+1))
	if err != nil || int64(len(data)) > maxBytes || uint64(len(data)) != file.UncompressedSize64 {
		return nil, BadAuthRequest("宠物包文件损坏或超过大小限制")
	}
	return data, nil
}

func parsePetManifest(data []byte) (PetManifest, error) {
	var manifest PetManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return manifest, BadAuthRequest("pet.json 格式无效")
	}
	if manifest.ID == "" || len(manifest.ID) > 64 {
		return manifest, BadAuthRequest("pet.json 缺少有效的 id")
	}
	for _, r := range manifest.ID {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_' || r == '-') {
			return manifest, BadAuthRequest("pet.json 的 id 只能包含字母、数字、下划线和连字符")
		}
	}
	if manifest.SpriteVersionNumber != 1 && manifest.SpriteVersionNumber != 2 {
		return manifest, BadAuthRequest("pet.json 的 spriteVersionNumber 只能是 1 或 2")
	}
	sheet := strings.TrimSpace(manifest.SpritesheetPath)
	if sheet == "" {
		sheet = "spritesheet.webp"
	}
	if !validPetFileName(sheet) || strings.ToLower(path.Ext(sheet)) != ".webp" {
		return manifest, BadAuthRequest("pet.json 的 spritesheetPath 必须是包内相对路径的 WebP")
	}
	manifest.SpritesheetPath = sheet
	if manifest.FrameMs != 0 && (manifest.FrameMs < 40 || manifest.FrameMs > 400) {
		return manifest, BadAuthRequest("pet.json 的 frameMs 须在 40–400 之间")
	}
	for state, row := range manifest.StateRows {
		switch state {
		case "idle", "queued", "running", "waiting_approval", "waiting_user", "completed", "failed", "cancelled", "rejected":
		default:
			return manifest, BadAuthRequest("pet.json 包含未知的助手状态：" + state)
		}
		rows := 9
		if manifest.SpriteVersionNumber == 2 {
			rows = 11
		}
		if row < 0 || row >= rows {
			return manifest, BadAuthRequest("pet.json 的状态行超出精灵图范围")
		}
	}
	return manifest, nil
}

func validatePetSprite(data []byte, version int) error {
	config, err := webp.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return BadAuthRequest("精灵图不是有效的 WebP")
	}
	expectedHeight := petSpriteV1Height
	rows := 9
	if version == 2 {
		expectedHeight = petSpriteV2Height
		rows = 11
	}
	if config.Width != petSpriteWidth || config.Height != expectedHeight || expectedHeight%rows != 0 {
		return BadAuthRequest("精灵图尺寸须为 1536×1872（v1）或 1536×2288（v2）")
	}
	return nil
}

func validatePetArchive(reader io.ReaderAt, size int64) (PetManifest, error) {
	if size <= 0 || size > PetPackageMaxBytes {
		return PetManifest{}, BadAuthRequest("宠物包须为非空文件且不超过 32 MiB")
	}
	archive, err := zip.NewReader(reader, size)
	if err != nil {
		return PetManifest{}, BadAuthRequest("无法读取宠物 ZIP")
	}
	if len(archive.File) == 0 || len(archive.File) > petMaxEntries {
		return PetManifest{}, BadAuthRequest("宠物包文件数量无效")
	}
	files := map[string]*zip.File{}
	folded := map[string]bool{}
	var total uint64
	for _, file := range archive.File {
		name := strings.TrimSuffix(file.Name, "/")
		if !validPetFileName(name) {
			return PetManifest{}, BadAuthRequest("宠物包包含非法路径")
		}
		if folded[strings.ToLower(name)] {
			return PetManifest{}, BadAuthRequest("宠物包包含重复路径")
		}
		folded[strings.ToLower(name)] = true
		if file.FileInfo().IsDir() {
			continue
		}
		if !file.Mode().IsRegular() {
			return PetManifest{}, BadAuthRequest("宠物包仅允许普通文件")
		}
		if file.UncompressedSize64 > uint64(petMaxFileBytes) || total > petMaxExpanded-file.UncompressedSize64 {
			return PetManifest{}, BadAuthRequest("宠物包解压内容超过限制")
		}
		total += file.UncompressedSize64
		switch strings.ToLower(path.Ext(name)) {
		case ".json", ".webp":
		default:
			return PetManifest{}, BadAuthRequest("宠物包仅支持 pet.json 与精灵图 WebP")
		}
		files[name] = file
	}
	manifestFile := files["pet.json"]
	if manifestFile == nil {
		return PetManifest{}, BadAuthRequest("宠物包缺少 pet.json")
	}
	manifestData, err := readPetZipFile(manifestFile, petManifestBytes)
	if err != nil {
		return PetManifest{}, err
	}
	manifest, err := parsePetManifest(manifestData)
	if err != nil {
		return PetManifest{}, err
	}
	sheetFile := files[manifest.SpritesheetPath]
	if sheetFile == nil {
		return PetManifest{}, BadAuthRequest("宠物包缺少精灵图：" + manifest.SpritesheetPath)
	}
	sheetData, err := readPetZipFile(sheetFile, petMaxFileBytes)
	if err != nil {
		return PetManifest{}, err
	}
	if err := validatePetSprite(sheetData, manifest.SpriteVersionNumber); err != nil {
		return PetManifest{}, err
	}
	return manifest, nil
}

func (s *Service) UploadPetPackage(actor *model.User, header *multipart.FileHeader) (*PetPackageImport, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	return s.uploadPetPackage(actor, header)
}

func (s *Service) uploadPetPackage(actor *model.User, header *multipart.FileHeader) (*PetPackageImport, error) {
	if header == nil || header.Size <= 0 || header.Size > PetPackageMaxBytes {
		return nil, BadAuthRequest("请选择不超过 32 MiB 的宠物包 ZIP")
	}
	file, err := header.Open()
	if err != nil {
		return nil, err
	}
	defer file.Close()
	reader, ok := file.(io.ReaderAt)
	if !ok {
		return nil, BadAuthRequest("宠物包 ZIP 无法随机读取")
	}
	manifest, err := validatePetArchive(reader, header.Size)
	if err != nil {
		return nil, err
	}
	if header.Header == nil {
		header.Header = make(map[string][]string)
	}
	header.Header.Set("Content-Type", "application/zip")
	resource, err := s.uploadLocalResource(actor.ID, header, petResourceKind, 0, 0, 0)
	if err != nil {
		return nil, err
	}
	return &PetPackageImport{ResourceID: resource.ID, Manifest: manifest}, nil
}

func (s *Service) validatePetResource(actor *model.User, id, currentID string) (PetManifest, error) {
	resource, err := s.repo.Resource(id)
	if err != nil || resource.Kind != petResourceKind || resource.Provider != "local" || resource.Status != model.ResourceStatusReady {
		return PetManifest{}, BadAuthRequest("宠物形象不存在或未就绪")
	}
	if id != currentID && resource.UserID != actor.ID {
		return PetManifest{}, Forbidden("只能启用自己上传的宠物形象")
	}
	_, body, err := s.OpenResource(resource.UserID, id)
	if err != nil {
		return PetManifest{}, err
	}
	defer body.Close()
	reader, ok := body.(io.ReaderAt)
	if !ok {
		return PetManifest{}, BadAuthRequest("宠物形象无法读取")
	}
	return validatePetArchive(reader, resource.Size)
}

func (s *Service) PetAsset(actor *model.User, id, name string) ([]byte, string, error) {
	if !validPetFileName(name) {
		return nil, "", BadAuthRequest("宠物形象文件路径无效")
	}
	_, appearance, err := s.readAppearance()
	if err != nil {
		return nil, "", err
	}
	active := appearance.Canvas.AvatarType == "pet" && appearance.Canvas.PetResourceID == id
	resource, err := s.repo.Resource(id)
	if err != nil || resource.Kind != petResourceKind || resource.Provider != "local" || resource.Status != model.ResourceStatusReady {
		return nil, "", NotFound("宠物形象不存在")
	}
	if !active {
		if actor == nil {
			return nil, "", NotFound("宠物形象未启用")
		}
		if err := requirePersonalAppearanceActor(actor); err != nil {
			return nil, "", err
		}
		if resource.UserID != actor.ID {
			return nil, "", Forbidden("不能读取其他账号未启用的宠物形象")
		}
	}
	_, body, err := s.OpenResource(resource.UserID, id)
	if err != nil {
		return nil, "", err
	}
	defer body.Close()
	reader, ok := body.(io.ReaderAt)
	if !ok {
		return nil, "", BadAuthRequest("宠物形象无法读取")
	}
	archive, err := zip.NewReader(reader, resource.Size)
	if err != nil {
		return nil, "", BadAuthRequest("宠物 ZIP 损坏")
	}
	files := make(map[string]*zip.File, len(archive.File))
	for _, file := range archive.File {
		if !file.FileInfo().IsDir() {
			files[strings.TrimSuffix(file.Name, "/")] = file
		}
	}
	manifestFile := files["pet.json"]
	if manifestFile == nil {
		return nil, "", BadAuthRequest("宠物包缺少 pet.json")
	}
	manifestData, err := readPetZipFile(manifestFile, petManifestBytes)
	if err != nil {
		return nil, "", err
	}
	manifest, err := parsePetManifest(manifestData)
	if err != nil {
		return nil, "", err
	}
	if name == "pet.json" {
		return manifestData, "application/json", nil
	}
	if name != manifest.SpritesheetPath {
		return nil, "", NotFound("宠物形象文件不存在")
	}
	file := files[name]
	if file == nil {
		return nil, "", NotFound("宠物形象文件不存在")
	}
	data, err := readPetZipFile(file, petMaxFileBytes)
	if err != nil {
		return nil, "", err
	}
	if err := validatePetSprite(data, manifest.SpriteVersionNumber); err != nil {
		return nil, "", err
	}
	return data, "image/webp", nil
}

func (s *Service) petAvailable(id string) bool {
	resource, err := s.repo.Resource(id)
	return err == nil && resource.Kind == petResourceKind && resource.Provider == "local" && resource.Status == model.ResourceStatusReady
}
