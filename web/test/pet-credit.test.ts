import { expect, test } from "bun:test";

import { petLicenseIsNonCommercial } from "../src/components/canvas/pet-credit";

test("pet credit marks non-commercial licenses without flagging permissive ones", () => {
    for (const license of ["CC BY-NC 4.0", "CC BY-NC-SA 4.0", "Creative Commons Non-Commercial", "非商业", "非営利", "비상업"]) {
        expect(petLicenseIsNonCommercial(license)).toBe(true);
    }
    for (const license of ["CC BY 4.0", "CC0-1.0", "MIT", "项目内置素材", ""]) {
        expect(petLicenseIsNonCommercial(license)).toBe(false);
    }
    expect(petLicenseIsNonCommercial(undefined)).toBe(false);
});
