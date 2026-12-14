package app

import (
	"yingce/backend/internal/imagebilling"
	"yingce/backend/internal/kernel"
	"yingce/backend/internal/model"
)

// maxFreeReferenceImages 限制「免费参考图张数」的合理范围，避免误填把成本永久计成 0。
const maxFreeReferenceImages = 128

func validateCreditCostPricing(capability, billingMode string, cost model.CreditCostPricing) error {
	// 参考素材的叠加成本只属于视频模型：图片、文本没有「输入视频秒数」或「超出免费额度的参考图」这两个维度。
	// 校验必须放在下面把非 Token 档 capability 清空之前，否则按秒档永远判断不到视频能力。
	if capability != "video" && (cost.ReferenceVideoSecondPriceMicrocredits != 0 || cost.ReferenceImagePriceMicrocredits != 0 || cost.FreeReferenceImages != 0) {
		return BadAuthRequest("只有视频模型可以配置参考视频秒价或参考图片成本")
	}
	if cost.FreeReferenceImages < 0 || cost.FreeReferenceImages > maxFreeReferenceImages {
		return BadAuthRequest("免费参考图片张数必须是 0 到 128 的整数")
	}
	if cost.Configured && billingMode == imagebilling.Mode {
		if capability != "image" {
			return BadAuthRequest("图片用量成本仅适用于图片模型")
		}
		if err := imagebilling.Validate(cost.ImagePricing); err != nil {
			return BadAuthRequest(err.Error())
		}
	}
	for _, price := range []int64{cost.UnitPriceMicrocredits, cost.InputTokenPriceMicrocredits, cost.OutputTokenPriceMicrocredits, cost.CachedTokenPriceMicrocredits, cost.CacheWriteTokenPriceMicrocredits, cost.ReferenceVideoUnitPriceMicrocredits, cost.ReferenceVideoOutputTokenPriceMicrocredits, cost.ReferenceVideoSecondPriceMicrocredits, cost.ReferenceImagePriceMicrocredits} {
		if price < 0 || price > 1_000_000_000_000 {
			return BadAuthRequest("积分成本价必须在 0 到 1000000 积分之间")
		}
	}
	if !cost.Configured {
		return nil
	}
	if billingMode != "token" {
		capability = ""
	}
	return validateTokenPrices(capability, cost.InputTokenPriceMicrocredits, cost.OutputTokenPriceMicrocredits, cost.CachedTokenPriceMicrocredits, cost.CacheWriteTokenPriceMicrocredits)
}

func snapshotCreditCost(order *model.BillingOrder, tier *model.ChannelModelPriceTier, quantity int64, estimate tokenBillingEstimate) {
	if tier == nil {
		return
	}
	order.CostPricing = tier.CostPricing
	order.CostBillingMode = tier.BillingMode
	order.CostQuantity = 1
	if tier.BillingMode == "per_second" {
		order.CostQuantity = quantity
	}
	if tier.BillingMode == "token" && estimate.Video != nil {
		order.CostVideoFormulaTokens = estimate.Video.FormulaTokens
	}
	// 参考视频按带参考视频价格计费的订单，成本也换成带参考视频成本价；按秒数量与售价一致，
	// 含参考视频秒数。快照保存实际生效的成本价，结算和日志成本无需再判断参考视频。
	if order.ReferenceVideoBilled {
		switch tier.BillingMode {
		case "per_second":
			order.CostPricing.UnitPriceMicrocredits = order.CostPricing.ReferenceVideoUnitPriceMicrocredits
			order.CostQuantity = order.Quantity
		case "token":
			order.CostPricing.OutputTokenPriceMicrocredits = order.CostPricing.ReferenceVideoOutputTokenPriceMicrocredits
		}
	}
}

// 成本使用下单快照和真实用量，不套用销售倍率或用户扣费上限。
// 未结算、未配置或无法确定用量时不编造金额，历史订单也不反查当前价格。
func billingCreditCost(order model.BillingOrder) (*int64, error) {
	if !order.CostPricing.Configured || order.Status != model.BillingStatusSettled {
		return nil, nil
	}
	cost := order.CostPricing
	var amount int64
	var err error
	switch order.CostBillingMode {
	case imagebilling.Mode:
		amount, err = imagebilling.Amount(cost.ImagePricing, order.ImageUsage, 10_000)
	case "fixed_request", "per_second":
		amount, err = creditAmount(cost.UnitPriceMicrocredits, order.CostQuantity, 10_000)
	case "token":
		input, output, cached, cacheWrite := order.InputTokens, order.OutputTokens, order.CachedTokens, order.CacheWriteTokens
		if !order.UsageAvailable {
			if order.Capability != "video" || order.CostVideoFormulaTokens <= 0 {
				return nil, nil
			}
			input, cached, cacheWrite, output = 0, 0, 0, order.CostVideoFormulaTokens
		}
		amount, err = kernel.TokenBillingAmount(10_000,
			kernel.TokenBillingTerm{Tokens: max(0, input-cached-cacheWrite), PriceMicrocredits: cost.InputTokenPriceMicrocredits},
			kernel.TokenBillingTerm{Tokens: output, PriceMicrocredits: cost.OutputTokenPriceMicrocredits},
			kernel.TokenBillingTerm{Tokens: cached, PriceMicrocredits: cost.CachedTokenPriceMicrocredits},
			kernel.TokenBillingTerm{Tokens: cacheWrite, PriceMicrocredits: cost.CacheWriteTokenPriceMicrocredits},
		)
	default:
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	extra, err := referenceMaterialCost(order, cost)
	if err != nil {
		return nil, err
	}
	amount += extra
	return &amount, nil
}

// referenceMaterialCost 按上游「素材分别计费」的计量叠加成本：输入视频按实测秒数、
// 参考图片按超出免费额度的张数。两者都是价格档上的显式配置，未配置就是 0，不绑定任何厂商。
// 开启「带参考视频」成本价的订单，参考视频秒数已经计入 CostQuantity，这里不再重复计算。
func referenceMaterialCost(order model.BillingOrder, cost model.CreditCostPricing) (int64, error) {
	var total int64
	if cost.ReferenceVideoSecondPriceMicrocredits > 0 && !order.ReferenceVideoBilled && order.ReferenceVideoMillis > 0 {
		seconds := (order.ReferenceVideoMillis + 999) / 1000
		amount, err := creditAmount(cost.ReferenceVideoSecondPriceMicrocredits, seconds, 10_000)
		if err != nil {
			return 0, err
		}
		total += amount
	}
	if cost.ReferenceImagePriceMicrocredits > 0 {
		billable := order.ReferenceImageCount - cost.FreeReferenceImages
		if billable > 0 {
			amount, err := creditAmount(cost.ReferenceImagePriceMicrocredits, billable, 10_000)
			if err != nil {
				return 0, err
			}
			total += amount
		}
	}
	return total, nil
}
