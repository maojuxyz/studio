package handler

import (
	"bytes"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"yingce/backend/internal/model"
	"yingce/backend/internal/service"
)

func registerPetPackageRoutes(r *gin.RouterGroup, svc *service.Service) {
	upload := func(admin bool) gin.HandlerFunc {
		return func(c *gin.Context) {
			actor, err := currentUser(c, svc)
			if err != nil {
				failService(c, err)
				return
			}
			if admin {
				if err := svc.RequireAdmin(actor); err != nil {
					failService(c, err)
					return
				}
			}
			policy, available := loadRuntimePolicy(c, svc)
			if !available || !enforceRateLimit(c, "pet-upload:"+actor.ID, policy.Request.ResourceUploadPerMinute, time.Minute) {
				return
			}
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, service.PetPackageMaxBytes+(1<<20))
			file, err := c.FormFile("file")
			if c.Request.MultipartForm != nil {
				defer c.Request.MultipartForm.RemoveAll()
			}
			if err != nil {
				fail(c, http.StatusBadRequest, err)
				return
			}
			var result *service.PetPackageImport
			if admin {
				result, err = svc.UploadPetPackage(actor, file)
			} else {
				result, err = svc.UploadPersonalPetPackage(actor, file)
			}
			if err != nil {
				failService(c, err)
				return
			}
			ok(c, gin.H{"pet": result})
		}
	}
	r.POST("/admin/settings/appearance/pets", upload(true))
	r.POST("/appearance/pets", upload(false))

	serve := func(scope string) gin.HandlerFunc {
		return func(c *gin.Context) {
			var actor *model.User
			if scope != "public" {
				var err error
				actor, err = currentUser(c, svc)
				if err != nil {
					failService(c, err)
					return
				}
				if scope == "admin" {
					if err := svc.RequireAdmin(actor); err != nil {
						failService(c, err)
						return
					}
				}
			}
			name := strings.TrimPrefix(c.Param("file"), "/")
			var data []byte
			var mimeType string
			var err error
			if scope == "personal" {
				data, mimeType, err = svc.PersonalPetAsset(actor, c.Param("id"), name)
			} else {
				data, mimeType, err = svc.PetAsset(actor, c.Param("id"), name)
			}
			if err != nil {
				failService(c, err)
				return
			}
			c.Header("X-Content-Type-Options", "nosniff")
			c.Header("Content-Security-Policy", "default-src 'none'; img-src 'self'")
			c.Header("Content-Type", mimeType)
			if scope != "public" {
				c.Header("Cache-Control", "private, no-store")
			} else {
				c.Header("Cache-Control", "public, max-age=31536000, immutable")
			}
			http.ServeContent(c.Writer, c.Request, name, time.Time{}, bytes.NewReader(data))
		}
	}
	r.GET("/public/appearance/pets/:id/*file", serve("public"))
	r.GET("/admin/settings/appearance/pets/:id/*file", serve("admin"))
	r.GET("/appearance/pets/:id/*file", serve("personal"))
}
