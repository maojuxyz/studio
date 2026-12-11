package app

import "testing"

func TestNormalizeCanvasAppearanceAcceptsBuiltinPet(t *testing.T) {
	value := defaultCanvasAppearance()
	value.AvatarType = "pet"
	value.PetResourceID = "builtin:yingce"
	got, err := normalizeCanvasAppearance(value)
	if err != nil {
		t.Fatalf("normalizeCanvasAppearance() error = %v", err)
	}
	if got.AvatarType != "pet" || got.PetResourceID != "builtin:yingce" {
		t.Fatalf("normalizeCanvasAppearance() = %#v", got)
	}
}

func TestNormalizeCanvasAppearanceRejectsInvalidPet(t *testing.T) {
	for _, resourceID := range []string{"", "builtin:", "builtin:../evil", "builtin:YingCe", "builtin:yingce/x", "bad id", "a:b", "x/../y"} {
		value := defaultCanvasAppearance()
		value.AvatarType = "pet"
		value.PetResourceID = resourceID
		if _, err := normalizeCanvasAppearance(value); err == nil {
			t.Fatalf("pet resource %q was accepted", resourceID)
		}
	}
}

func TestIsEmptyCanvasAppearanceIncludesPetResource(t *testing.T) {
	value := CanvasAppearance{PetResourceID: "builtin:yingce"}
	if isEmptyCanvasAppearance(value) {
		t.Fatal("pet resource must not be treated as an empty appearance")
	}
}
