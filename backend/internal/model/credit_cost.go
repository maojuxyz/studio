package model

// CreditCostPricing 仅供管理员配置和内部核算。持有者必须使用 json:"-"，
// 管理端通过专用响应投影公开，禁止随用户目录、报价或账单序列化。
type CreditCostPricing struct {
	ImagePricing                     *ImagePricing `json:"imagePricing,omitempty" gorm:"serializer:json;type:text"`
	Configured                       bool          `json:"configured" gorm:"not null;default:false"`
	UnitPriceMicrocredits            int64         `json:"unitPriceMicrocredits" gorm:"not null;default:0"`
	InputTokenPriceMicrocredits      int64         `json:"inputTokenPriceMicrocredits" gorm:"not null;default:0"`
	OutputTokenPriceMicrocredits     int64         `json:"outputTokenPriceMicrocredits" gorm:"not null;default:0"`
	CachedTokenPriceMicrocredits     int64         `json:"cachedTokenPriceMicrocredits" gorm:"not null;default:0"`
	CacheWriteTokenPriceMicrocredits int64         `json:"cacheWriteTokenPriceMicrocredits" gorm:"not null;default:0"`
	// 带参考视频的成本价，仅视频模型开启参考视频计费且请求挂参考视频时使用：按秒档替代 Unit，Token 档替代 Output。
	ReferenceVideoUnitPriceMicrocredits        int64 `json:"referenceVideoUnitPriceMicrocredits" gorm:"not null;default:0"`
	ReferenceVideoOutputTokenPriceMicrocredits int64 `json:"referenceVideoOutputTokenPriceMicrocredits" gorm:"not null;default:0"`
	// 上游按素材分别计费时，成本在「主计量」（输出秒 / 次数 / Token / 图片用量）之外再叠加这两个维度：
	// 输入视频每秒的秒价，以及超出免费额度的参考图片每张单价。它们只影响成本核算，
	// 不改变用户售价；未配置（0）表示该维度不单独计成本。具体单价由管理员按厂商价目填写。
	ReferenceVideoSecondPriceMicrocredits int64 `json:"referenceVideoSecondPriceMicrocredits" gorm:"not null;default:0"`
	ReferenceImagePriceMicrocredits       int64 `json:"referenceImagePriceMicrocredits" gorm:"not null;default:0"`
	FreeReferenceImages                   int64 `json:"freeReferenceImages" gorm:"not null;default:0"`
}

// BillingCostSnapshot 独立于销售价格，切换供应线路时始终更新为实际执行线路的成本。
type BillingCostSnapshot struct {
	CostPricing            CreditCostPricing `json:"-" gorm:"embedded;embeddedPrefix:cost_"`
	CostBillingMode        string            `json:"-" gorm:"size:32;not null;default:''"`
	CostQuantity           int64             `json:"-" gorm:"not null;default:0"`
	CostVideoFormulaTokens int64             `json:"-" gorm:"not null;default:0"`
}
