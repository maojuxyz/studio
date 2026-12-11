package app

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"yingce/backend/internal/model"
)

func petSpriteFixture(t *testing.T) []byte {
	t.Helper()
	data, err := os.ReadFile("testdata/pet-spritesheet.webp")
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func petTestZIP(t *testing.T, manifest string, files map[string][]byte) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	if manifest != "" {
		entry, err := writer.Create("pet.json")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write([]byte(manifest)); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range files {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func TestPetArchiveValidation(t *testing.T) {
	sprite := petSpriteFixture(t)
	validManifest := `{"id":"yingce","displayName":"小影","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1,"frameMs":110,"author":"测试作者","license":"CC BY-NC 4.0"}`
	data := petTestZIP(t, validManifest, map[string][]byte{"spritesheet.webp": sprite})
	manifest, err := validatePetArchive(bytes.NewReader(data), int64(len(data)))
	if err != nil || manifest.ID != "yingce" || manifest.SpritesheetPath != "spritesheet.webp" || manifest.Author != "测试作者" {
		t.Fatalf("valid pet rejected: manifest=%+v err=%v", manifest, err)
	}

	tests := []struct {
		name     string
		manifest string
		files    map[string][]byte
	}{
		{"missing manifest", "", map[string][]byte{"spritesheet.webp": sprite}},
		{"missing sprite", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1}`, nil},
		{"wrong version for sheet", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":2}`, map[string][]byte{"spritesheet.webp": sprite}},
		{"invalid id", `{"id":"../evil","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1}`, map[string][]byte{"spritesheet.webp": sprite}},
		{"path traversal sheet", `{"id":"yingce","spritesheetPath":"../spritesheet.webp","spriteVersionNumber":1}`, map[string][]byte{"spritesheet.webp": sprite}},
		{"not webp", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1}`, map[string][]byte{"spritesheet.webp": []byte("not an image")}},
		{"unknown state", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1,"stateRows":{"dancing":0}}`, map[string][]byte{"spritesheet.webp": sprite}},
		{"row out of range", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1,"stateRows":{"idle":9}}`, map[string][]byte{"spritesheet.webp": sprite}},
		{"unsupported file", `{"id":"yingce","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1}`, map[string][]byte{"spritesheet.webp": sprite, "readme.txt": []byte("no")}},
		{"missing sheet reference", `{"id":"yingce","spritesheetPath":"other.webp","spriteVersionNumber":1}`, map[string][]byte{"spritesheet.webp": sprite}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			data := petTestZIP(t, test.manifest, test.files)
			if _, err := validatePetArchive(bytes.NewReader(data), int64(len(data))); err == nil {
				t.Fatal("invalid pet package accepted")
			}
		})
	}
}

func TestPetUploadEnableAndServe(t *testing.T) {
	svc, _, _, admin := newAppearanceTestService(t)
	manifest := `{"id":"yingce","displayName":"小影","spritesheetPath":"spritesheet.webp","spriteVersionNumber":1,"author":"测试作者","license":"CC BY-NC 4.0","sourceUrl":"https://codexpet.top/pets/yingce"}`
	data := petTestZIP(t, manifest, map[string][]byte{"spritesheet.webp": petSpriteFixture(t)})
	imported, err := svc.UploadPetPackage(admin, multipartFileHeader(t, "pet.zip", "application/zip", data))
	if err != nil {
		t.Fatal(err)
	}
	resource, err := svc.repo.Resource(imported.ResourceID)
	if err != nil || resource.Kind != petResourceKind || resource.Provider != "local" {
		t.Fatalf("resource=%+v err=%v", resource, err)
	}
	if _, _, err := svc.PetAsset(nil, imported.ResourceID, "pet.json"); err == nil {
		t.Fatal("unpublished pet is publicly accessible")
	}

	appearance, err := svc.AdminAppearance(admin)
	if err != nil {
		t.Fatal(err)
	}
	appearance.Canvas.AvatarType = "pet"
	appearance.Canvas.PetResourceID = imported.ResourceID
	other := &model.User{ID: "other-pet-admin", Role: model.UserRoleAdmin, Status: model.UserStatusActive}
	if _, err := svc.UpdateAppearance(other, appearance.AppearanceSetting); err == nil {
		t.Fatal("another administrator enabled an unowned pet")
	}
	if _, err := svc.UpdateAppearance(admin, appearance.AppearanceSetting); err != nil {
		t.Fatal(err)
	}

	manifestData, mimeType, err := svc.PetAsset(nil, imported.ResourceID, "pet.json")
	if err != nil || mimeType != "application/json" {
		t.Fatalf("pet.json mime=%q err=%v", mimeType, err)
	}
	var saved PetManifest
	if err := json.Unmarshal(manifestData, &saved); err != nil || saved.ID != "yingce" || saved.Author != "测试作者" {
		t.Fatalf("served manifest=%+v err=%v", saved, err)
	}
	sprite, mimeType, err := svc.PetAsset(nil, imported.ResourceID, "spritesheet.webp")
	if err != nil || mimeType != "image/webp" || !bytes.Equal(sprite, petSpriteFixture(t)) {
		t.Fatalf("sprite mime=%q bytes=%d err=%v", mimeType, len(sprite), err)
	}
	for _, name := range []string{"../pet.json", "spritesheet.png", "missing.webp"} {
		if _, _, err := svc.PetAsset(nil, imported.ResourceID, name); err == nil {
			t.Fatalf("invalid pet asset %q was served", name)
		}
	}
}

func TestNormalizeCanvasAppearanceAcceptsUploadedPet(t *testing.T) {
	for _, id := range []string{"builtin:yingce", "RES_000001"} {
		value := defaultCanvasAppearance()
		value.AvatarType = "pet"
		value.PetResourceID = id
		if _, err := normalizeCanvasAppearance(value); err != nil {
			t.Fatalf("pet resource %q rejected: %v", id, err)
		}
	}
	for _, id := range []string{"", "builtin:", "builtin:YingCe", "bad id", strings.Repeat("x", 81)} {
		value := defaultCanvasAppearance()
		value.AvatarType = "pet"
		value.PetResourceID = id
		if _, err := normalizeCanvasAppearance(value); err == nil {
			t.Fatalf("pet resource %q accepted", id)
		}
	}
}
