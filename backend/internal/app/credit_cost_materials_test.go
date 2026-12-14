package app

import (
	"testing"

	"yingce/backend/internal/model"
)

// 上游按「输出秒 + 输入视频秒 + 超出免费额度的参考图张数」分别计费时，成本要能把三项加在一起；
// 这些维度全部来自价格档配置，没有按厂商或模型写死。
func TestBillingCreditCostAddsReferenceMaterials(t *testing.T) {
	order := model.BillingOrder{
		BillingCostSnapshot: model.BillingCostSnapshot{
			CostPricing: model.CreditCostPricing{
				Configured:                            true,
				UnitPriceMicrocredits:                 500_000,
				ReferenceVideoSecondPriceMicrocredits: 800_000,
				ReferenceImagePriceMicrocredits:       200_000,
				FreeReferenceImages:                   5,
			},
			CostBillingMode: "per_second",
			CostQuantity:    5,
		},
		ReferenceVideoCount:  1,
		ReferenceVideoMillis: 3_000,
		ReferenceImageCount:  7,
		Status:               model.BillingStatusSettled,
	}
	cost, err := billingCreditCost(order)
	if err != nil || cost == nil {
		t.Fatalf("cost = %v, err = %v", cost, err)
	}
	// 5 秒 × 0.5 + 3 秒 × 0.8 + (7-5) 张 × 0.2 = 2.5 + 2.4 + 0.4
	if want := int64(5_300_000); *cost != want {
		t.Fatalf("cost = %d, want %d", *cost, want)
	}
}

// 开启「带参考视频」成本价的订单，CostQuantity 已经包含参考视频秒数，不能再叠加一次。
func TestBillingCreditCostDoesNotDoubleCountReferenceSeconds(t *testing.T) {
	order := model.BillingOrder{
		BillingCostSnapshot: model.BillingCostSnapshot{
			CostPricing: model.CreditCostPricing{
				Configured:                            true,
				UnitPriceMicrocredits:                 800_000,
				ReferenceVideoSecondPriceMicrocredits: 800_000,
			},
			CostBillingMode: "per_second",
			CostQuantity:    8,
		},
		ReferenceVideoCount:  1,
		ReferenceVideoMillis: 3_000,
		ReferenceVideoBilled: true,
		Status:               model.BillingStatusSettled,
	}
	cost, err := billingCreditCost(order)
	if err != nil || cost == nil {
		t.Fatalf("cost = %v, err = %v", cost, err)
	}
	if want := int64(6_400_000); *cost != want {
		t.Fatalf("cost = %d, want %d", *cost, want)
	}
}

// 未配置参考素材维度时保持原有成本口径，历史价格档不受影响。
func TestBillingCreditCostUnchangedWithoutReferenceMaterialPrices(t *testing.T) {
	order := model.BillingOrder{
		BillingCostSnapshot: model.BillingCostSnapshot{
			CostPricing:     model.CreditCostPricing{Configured: true, UnitPriceMicrocredits: 500_000},
			CostBillingMode: "per_second",
			CostQuantity:    5,
		},
		ReferenceVideoCount:  2,
		ReferenceVideoMillis: 9_000,
		ReferenceImageCount:  12,
		Status:               model.BillingStatusSettled,
	}
	cost, err := billingCreditCost(order)
	if err != nil || cost == nil {
		t.Fatalf("cost = %v, err = %v", cost, err)
	}
	if want := int64(2_500_000); *cost != want {
		t.Fatalf("cost = %d, want %d", *cost, want)
	}
}

func TestValidateCreditCostPricingRejectsReferenceMaterialsForNonVideo(t *testing.T) {
	for _, capability := range []string{"text", "image"} {
		cost := model.CreditCostPricing{Configured: true, ReferenceImagePriceMicrocredits: 200_000}
		if err := validateCreditCostPricing(capability, "fixed_request", cost); err == nil {
			t.Fatalf("%s accepted reference image cost", capability)
		}
	}
	video := model.CreditCostPricing{Configured: true, ReferenceImagePriceMicrocredits: 200_000, FreeReferenceImages: 5, ReferenceVideoSecondPriceMicrocredits: 800_000}
	if err := validateCreditCostPricing("video", "per_second", video); err != nil {
		t.Fatalf("video rejected reference material cost: %v", err)
	}
	if err := validateCreditCostPricing("video", "per_second", model.CreditCostPricing{Configured: true, FreeReferenceImages: maxFreeReferenceImages + 1}); err == nil {
		t.Fatal("accepted out-of-range free reference images")
	}
}
