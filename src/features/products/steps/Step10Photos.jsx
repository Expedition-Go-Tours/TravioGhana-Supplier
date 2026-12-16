import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useDropzone } from 'react-dropzone'
import { useQuery } from '@tanstack/react-query'
import { HelpCircle, Upload, Image, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Check, X, Trash2 } from 'lucide-react'
import { useProductBuilderStore } from '@/features/products/productBuilderStore'
import { useStepErrors } from '@/features/products/useStepErrors'
import { deleteTourPhoto, uploadPhotos, fetchTourPhotoIssues, tourPhotoIssuesKey } from '@/features/products/api'
import { removalIndices } from '@/features/products/photoSelection'
import PhotoIssuePill from '@/features/products/PhotoIssuePill'
import { findPhotoIssue, indexPhotoIssues } from '@/features/products/photoIssueCopy'
import {
  IDEAL_PHOTO_WIDTH,
  MAX_PHOTO_BYTES,
  MIN_PHOTOS,
  MIN_PHOTO_WIDTH,
  checkPhoto,
  rejectionMessage,
} from '@/features/products/photoRules'
import { safeId } from '@/lib/utils'
import { transformImage } from '@/lib/image'

// One row of placeholders. Five slots wrapped to a lonely second row and made
// the step scroll for no reason; the requirement is still five photos and the
// copy says so.
const EMPTY_SLOTS = 4

export default function Step10Photos() {
  const photos = useProductBuilderStore((s) => s.photos)
  const pendingFiles = useProductBuilderStore((s) => s._pendingFiles)
  const coverPhoto = useProductBuilderStore((s) => s.coverPhoto)
  const copyrightConfirmed = useProductBuilderStore((s) => s.copyrightConfirmed)
  const addPhoto = useProductBuilderStore((s) => s.addPhoto)
  const removePhoto = useProductBuilderStore((s) => s.removePhoto)
  const reorderPhotos = useProductBuilderStore((s) => s.reorderPhotos)
  const setPhotoUrl = useProductBuilderStore((s) => s.setPhotoUrl)
  const setCoverPhoto = useProductBuilderStore((s) => s.setCoverPhoto)
  const trackUploadedUrl = useProductBuilderStore((s) => s.trackUploadedUrl)
  const setField = useProductBuilderStore((s) => s.setField)
  const savedProductId = useProductBuilderStore((s) => s.savedProductId)
  const errors = useStepErrors(11)

  // The stored audit verdicts for the photos already on this tour. The badge on
  // the tile is the only place that can say *which* photo is the problem, and
  // this is the screen where it gets replaced.
  const { data: photoAudit } = useQuery({
    queryKey: tourPhotoIssuesKey(savedProductId),
    queryFn: () => fetchTourPhotoIssues(savedProductId),
    enabled: !!savedProductId,
    staleTime: 5 * 60 * 1000,
  })
  const issueIndex = useMemo(
    () => indexPhotoIssues(photoAudit?.issues),
    [photoAudit?.issues],
  )

  const [uploading, setUploading] = useState(new Set())
  const [uploadErrors, setUploadErrors] = useState({})
  // Files refused before upload, and the measured size of each accepted one.
  const [rejections, setRejections] = useState([])
  const [photoSizes, setPhotoSizes] = useState({})
  const [tipsOpen, setTipsOpen] = useState(true)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const dragIndex = useRef(null)
  const blobUrls = useRef({})

  useEffect(() => {
    const urls = blobUrls.current;
    return () => {
      Object.values(urls).forEach(URL.revokeObjectURL)
    }
  }, [])

  const getPreviewUrl = useCallback(
    (photo) => {
      if (photo.url) return transformImage(photo.url)
      const file = pendingFiles[photo.id]
      if (!file) return null
      if (!blobUrls.current[photo.id]) {
        blobUrls.current[photo.id] = URL.createObjectURL(file)
      }
      return blobUrls.current[photo.id]
    },
    [pendingFiles],
  )

  const uploadFile = useCallback(async (id, file) => {
    setUploading((prev) => new Set(prev).add(id))
    setUploadErrors((prev) => { const n = { ...prev }; delete n[id]; return n })
    try {
      const formData = new FormData()
      formData.append('photos', file)
      const res = await uploadPhotos(formData)
      const urls = res.data?.data?.photos || []
      if (urls.length > 0) {
        setPhotoUrl(id, urls[0])
        trackUploadedUrl(urls[0])
        if (!coverPhoto) setCoverPhoto(urls[0])
        const meta = res.data?.data?.photoMeta?.[0]
        if (meta && (meta.width > 0 || meta.problem)) {
          setPhotoSizes((prev) => ({
            ...prev,
            [id]: {
              width: meta.width || prev[id]?.width || 0,
              height: meta.height || prev[id]?.height || 0,
              lowRes: !!meta.lowRes,
              problem: meta.problem || null,
              reason: meta.reason || null,
            },
          }))
        }
      }
    } catch (err) {
      setUploadErrors((prev) => ({ ...prev, [id]: err.response?.data?.message || 'Upload failed' }))
    } finally {
      setUploading((prev) => {
        const n = new Set(prev)
        n.delete(id)
        return n
      })
    }
  }, [setPhotoUrl, trackUploadedUrl, setCoverPhoto, coverPhoto])

  const onDrop = useCallback(
    async (acceptedFiles, fileRejections) => {
      const nextRejections = (fileRejections || []).map((rejection) => rejectionMessage(rejection))

      for (const file of acceptedFiles) {
        // Read the real dimensions first: the "1280px, landscape" rule has
        // always been in the tips panel but was never actually checked, so
        // portrait and thumbnail-sized files reached the catalogue.
        const check = await checkPhoto(file)
        if (!check.ok) {
          nextRejections.push(`${file.name}: ${check.reason}`)
          continue
        }

        const id = safeId()
        setPhotoSizes((prev) => ({
          ...prev,
          [id]: {
            width: check.width,
            height: check.height,
            lowRes: check.lowRes,
            problem: check.problem || null,
            reason: check.reason || null,
          },
        }))
        addPhoto(id, file)
        uploadFile(id, file)
      }

      setRejections(nextRejections)
    },
    [addPhoto, uploadFile],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: true,
    accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'], 'image/avif': ['.avif'] },
    maxSize: MAX_PHOTO_BYTES,
  })

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const deselectAll = () => setSelectedIds(new Set())

  const deleteSelected = useCallback(async () => {
    const toRemove = photos.filter((p) => selectedIds.has(p.id))

    // Delete uploaded photos from Cloudinary + DB via backend
    if (savedProductId) {
      const uploaded = toRemove.filter((p) => p.url)
      await Promise.allSettled(
        uploaded.map((p) => deleteTourPhoto(savedProductId, p.url))
      )
    }

    toRemove.forEach((photo) => {
      if (blobUrls.current[photo.id]) {
        URL.revokeObjectURL(blobUrls.current[photo.id])
        delete blobUrls.current[photo.id]
      }
      if (photo.url && coverPhoto === photo.url) {
        setCoverPhoto('')
      }
    })

    // Remove by index, highest first. The old code removed "stale" indices
    // forwards and then removed the same rows again in reverse, which shifted
    // the array under itself and could delete photos that were never selected.
    // Descending indices are always valid because each removal happens below
    // every index still to come.
    removalIndices(photos, selectedIds).forEach((index) => removePhoto(index))

    setSelectedIds(new Set())
  }, [photos, selectedIds, savedProductId, coverPhoto, setCoverPhoto, removePhoto])

  const getSelectedIndex = () => {
    const idx = photos.findIndex((p) => selectedIds.has(p.id))
    return idx
  }

  const movePhoto = (from, to) => {
    if (to < 0 || to >= photos.length) return
    reorderPhotos(from, to)
  }

  const moveSelectedLeft = () => {
    const idx = getSelectedIndex()
    if (idx > 0) movePhoto(idx, idx - 1)
  }

  const moveSelectedRight = () => {
    const idx = getSelectedIndex()
    if (idx >= 0 && idx < photos.length - 1) movePhoto(idx, idx + 1)
  }

  const moveSelectedToFirst = () => {
    const idx = getSelectedIndex()
    if (idx > 0) movePhoto(idx, 0)
  }

  const moveSelectedToLast = () => {
    const idx = getSelectedIndex()
    if (idx >= 0 && idx < photos.length - 1) movePhoto(idx, photos.length - 1)
  }

  const handleRemove = useCallback(async (index) => {
    const photo = photos[index]
    if (!photo) return

    // If the photo has a Cloudinary URL and the tour is saved, delete from
    // Cloudinary + DB via the backend endpoint.
    if (photo.url && savedProductId) {
      try {
        await deleteTourPhoto(savedProductId, photo.url)
      } catch {
        // If the backend delete fails (e.g. photo already removed), still
        // remove from the local store so the user is not stuck.
      }
    }

    if (blobUrls.current[photo.id]) {
      URL.revokeObjectURL(blobUrls.current[photo.id])
      delete blobUrls.current[photo.id]
    }
    if (photo.url && coverPhoto === photo.url) {
      setCoverPhoto('')
    }
    setSelectedIds((prev) => { const n = new Set(prev); n.delete(photo.id); return n })
    removePhoto(index)
  }, [photos, savedProductId, coverPhoto, setCoverPhoto, removePhoto])

  const hasSelection = selectedIds.size > 0
  const emptySlots = Math.min(EMPTY_SLOTS, Math.max(0, MIN_PHOTOS - photos.length))
  // The first photo is the cover (the store keeps `coverPhoto` in sync with it),
  // so its resolution is what every search card will show.
  const coverSize = photos[0] ? photoSizes[photos[0].id] : null

  return (
    <div className="flex flex-col xl:flex-row gap-6">
      {/* Main content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-5">
          <h2 className="text-lg font-bold text-slate-900">Product Photos</h2>
          <HelpCircle className="w-5 h-5 text-slate-400" />
        </div>

        {/* Selection toolbar */}
        {hasSelection && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 mb-4 bg-white border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={deselectAll}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Deselect
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={moveSelectedToFirst}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                title="Move to first"
              >
                <ChevronLeft className="w-4 h-4" />
                <ChevronLeft className="w-4 h-4 -ml-2" />
              </button>
              <button
                type="button"
                onClick={moveSelectedLeft}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                title="Move left"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={moveSelectedRight}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                title="Move right"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={moveSelectedToLast}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                title="Move to last"
              >
                <ChevronRight className="w-4 h-4" />
                <ChevronRight className="w-4 h-4 -ml-2" />
              </button>
            </div>

            <button
              type="button"
              onClick={deleteSelected}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-500 rounded-lg hover:bg-red-600 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          </div>
        )}

        {/* Upload area */}
        <div
          {...getRootProps()}
          className={`border border-slate-200 rounded-xl p-6 text-center cursor-pointer transition-all bg-white hover:border-emerald-400 ${
            isDragActive ? 'border-emerald-500 bg-emerald-50' : ''
          }`}
          data-field="photos"
        >
          <input {...getInputProps()} />
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 mb-2">
            <button
              type="button"
              className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Upload photos
            </button>
            <span className="text-sm text-slate-500">or drag photos here</span>
          </div>
          <p className="text-xs text-slate-400">
            JPG, PNG, WebP or AVIF &bull; Recommended: landscape, at least {MIN_PHOTO_WIDTH}px wide (optional — flagged if not) &bull; Max 7MB each &bull; Minimum {MIN_PHOTOS} photos
          </p>
        </div>

        {/* Refused files. Shown before the grid so the reason sits next to the
            control that produced it, rather than as a toast that disappears. */}
        {rejections.length > 0 && (
          <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-amber-900">
                {rejections.length === 1 ? 'One photo was not added' : `${rejections.length} photos were not added`}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-5 text-amber-800">
                {rejections.map((reason, index) => (
                  <li key={`${index}-${reason}`}>{reason}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setRejections([])}
              aria-label="Dismiss"
              className="shrink-0 rounded-md p-1 text-amber-700 transition-colors hover:bg-amber-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Hint text */}
        {photos.length > 0 && !hasSelection && (
          <p className="text-xs text-slate-400 text-center mt-3">Drag to reorder &bull; Click to select</p>
        )}

        {errors.photos && <span className="text-[13px] text-red-600 font-medium mt-2 flex items-center gap-1">{errors.photos[0]}</span>}

        {/* Photo grid — four across from ×l so the tiles stay small enough to
            show the whole set without scrolling. */}
        <div className="grid grid-cols-2 gap-2.5 mt-4 sm:grid-cols-3 xl:grid-cols-4">
          {photos.map((photo, i) => {
            const src = getPreviewUrl(photo)
            const isUploaded = !!photo.url
            const isCover = isUploaded && coverPhoto === photo.url
            const isUploading = uploading.has(photo.id)
            const error = uploadErrors[photo.id]
            const isPending = !isUploaded && !isUploading && !error && !!pendingFiles[photo.id]
            const isSelected = selectedIds.has(photo.id)
            const auditIssue = photo.url ? findPhotoIssue(issueIndex, photo.url) : null
            const localSize = photoSizes[photo.id]
            const localIssue =
              !auditIssue && localSize?.problem && localSize.problem !== 'soft-on-desktop'
                ? {
                    problem: localSize.problem,
                    width: localSize.width,
                    height: localSize.height,
                  }
                : null

            return (
              <div
                key={photo.id}
                className={`group relative aspect-[4/3] rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 ring-2 ring-blue-500/30'
                    : isCover
                      ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                      : 'border-slate-200 hover:border-slate-300'
                } ${isUploading || isPending ? 'opacity-80' : ''} ${error ? 'border-red-400' : ''}`}
                draggable={!isUploading && !hasSelection}
                onDragStart={() => { dragIndex.current = i }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex.current !== null && dragIndex.current !== i) {
                    reorderPhotos(dragIndex.current, i)
                    dragIndex.current = null
                  }
                }}
                onClick={() => toggleSelect(photo.id)}
              >
                {/* Checkbox */}
                <div className={`absolute top-2 left-2 z-20 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                  <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                    isSelected ? 'bg-blue-500 border-blue-500' : 'bg-white/90 border-slate-300'
                  }`}>
                    {isSelected && (
                      <Check className="w-3 h-3 text-white" strokeWidth={3} />
                    )}
                  </div>
                </div>

                {src ? (
                  <img src={src} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-slate-100 grid place-items-center text-slate-400">
                    <Image className="w-8 h-8" />
                  </div>
                )}

                {i === 0 && (
                  <span className="absolute bottom-2 left-2 bg-white/90 text-emerald-700 text-xs font-semibold px-2.5 py-1 rounded-md z-10">
                    Main photo
                  </span>
                )}

                {auditIssue || localIssue ? (
                  <PhotoIssuePill
                    issue={auditIssue || localIssue}
                    imageSrc={src}
                    onRemove={() => handleRemove(i)}
                    className="absolute bottom-2 right-2 z-10"
                  />
                ) : photoSizes[photo.id]?.lowRes && (
                  <span
                    className="absolute right-2 bottom-2 z-10 rounded-md bg-amber-500/95 px-2 py-0.5 text-[10px] font-semibold text-white"
                    title={`${photoSizes[photo.id].width}px wide — it will soften on large screens`}
                  >
                    Low res
                  </span>
                )}

                <button
                  className="absolute top-2 right-2 w-7 h-7 rounded-full border-0 bg-black/50 text-white cursor-pointer grid place-items-center text-xs hover:bg-black/70 transition-colors z-20"
                  onClick={(e) => { e.stopPropagation(); handleRemove(i) }}
                  type="button"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                {isUploading && (
                  <div className="absolute inset-0 bg-black/30 grid place-items-center">
                    <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  </div>
                )}

                {error && (
                  <div className="absolute inset-0 bg-red-500/20 grid place-items-center">
                    <button
                      className="text-white text-xs font-semibold bg-red-600 px-3 py-1.5 rounded-lg border-0 cursor-pointer hover:bg-red-700"
                      onClick={(e) => {
                        e.stopPropagation()
                        const file = pendingFiles[photo.id]
                        if (file) uploadFile(photo.id, file)
                      }}
                      type="button"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {isPending && (
                  <div className="absolute inset-0 bg-black/20 grid place-items-center pointer-events-none">
                    <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  </div>
                )}
              </div>
            )
          })}

          {Array.from({ length: emptySlots }).map((_, i) => (
            <div
              key={`empty-${i}`}
              className="aspect-[4/3] rounded-lg border-2 border-dashed border-slate-200 bg-slate-50 grid place-items-center"
            >
              <Image className="w-6 h-6 text-slate-300" />
            </div>
          ))}
        </div>

        {coverSize?.lowRes && (
          <p className="mt-2 text-xs leading-5 text-amber-700">
            The main photo is {coverSize.width}px wide. It appears on every search card — use one at
            least {IDEAL_PHOTO_WIDTH}px for a sharp result.
          </p>
        )}

        {/* Copyright confirmation */}
        <label className="flex items-start gap-3 cursor-pointer mt-6">
          <input
            type="checkbox"
            checked={copyrightConfirmed}
            onChange={(e) => setField('copyrightConfirmed', e.target.checked)}
            className="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            data-field="copyrightConfirmed"
          />
          <span className="text-sm text-slate-600 leading-relaxed">
            I confirm that I own the copyright for these pictures and have obtained model release forms for any recognizable faces depicted. I affirm that I have not used any trademarks, logos, or imagery from third parties without proper authorization. I understand that I am liable for any copyright or trademark infringement. For more information, please visit our{' '}
            <a href="#" className="text-emerald-600 underline hover:text-emerald-700">terms and conditions</a>.
          </span>
        </label>
        {errors.copyrightConfirmed && <span className="text-[13px] text-red-600 font-medium mt-1 flex items-center gap-1">{errors.copyrightConfirmed[0]}</span>}
      </div>

      {/* Sidebar */}
      <div className="w-full xl:w-[280px] shrink-0">
        <div className="xl:sticky xl:top-4 space-y-5">
          {/* Tips & requirements */}
          <div>
            <button
              type="button"
              onClick={() => setTipsOpen(!tipsOpen)}
              className="flex items-center justify-between w-full text-left"
            >
              <h3 className="text-base font-bold text-slate-900">Tips & requirements</h3>
              {tipsOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {tipsOpen && (
              <div className="mt-3 space-y-4">
                <ul className="text-sm text-slate-600 space-y-2 list-disc pl-4">
                  <li>Choose bright and colorful photos that show what the activity is about. The more the better.</li>
                  <li>Put the best one first because it's shown in search results too.</li>
                  <li>Use realistic photos to help manage expectations about crowds, group sizes, and any transport types used.</li>
                </ul>

                {/* Do */}
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="text-sm font-bold text-emerald-700">Do</span>
                  </div>
                  <ul className="text-sm text-slate-600 space-y-1 list-disc pl-4">
                    <li>Landscape photos (recommended — flagged if not)</li>
                    <li>At least 1280 pixels wide (recommended — flagged if not)</li>
                    <li>JPG, JPEG, PNG, WebP, or AVIF file types</li>
                    <li>7MB maximum file size</li>
                  </ul>
                </div>

                {/* Don't */}
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="w-5 h-5 rounded-full bg-red-100 text-red-600 grid place-items-center">
                      <X className="w-3 h-3" />
                    </span>
                    <span className="text-sm font-bold text-red-600">Don't</span>
                  </div>
                  <ul className="text-sm text-slate-600 space-y-1 list-disc pl-4">
                    <li>Photographer or logo watermarks</li>
                    <li>Readable license plates</li>
                    <li>AI-generated images</li>
                    <li>Photos of printed maps</li>
                    <li>Branded bus routes</li>
                    <li>Portrait/vertical format</li>
                    <li>Black and white photos</li>
                    <li>Selfies</li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
