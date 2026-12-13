import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { HttpError } from './errors.js'

const UPLOAD_DIR = path.resolve('uploads')

export function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
}

/** Persist a data-URL image and return a public /uploads path, or pass through http(s) URLs. */
export function resolvePhotoInput(value) {
  if (value == null || value === '') return null
  if (typeof value !== 'string') throw new HttpError(400, 'Photo must be a URL or image data.')
  if (/^https?:\/\//i.test(value) || value.startsWith('/uploads/')) return value
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(value)
  if (!match) throw new HttpError(400, 'Use a PNG, JPEG, or WebP image.')
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()
  const buffer = Buffer.from(match[2], 'base64')
  if (buffer.length > 1_500_000) throw new HttpError(400, 'Image must be under 1.5 MB.')
  ensureUploadDir()
  const filename = `${crypto.randomBytes(10).toString('hex')}.${ext}`
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer)
  return `/uploads/${filename}`
}
