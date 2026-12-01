import crypto from 'node:crypto'
import path from 'node:path'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED'
})

const MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'application/pdf': '.pdf',
  'application/zip': '.zip'
}

function resolveExt(filename = '', contentType = '') {
  const rawExt = path.extname(String(filename)).toLowerCase().replace(/[^a-z0-9.]/g, '')
  if (rawExt && rawExt.length <= 6) return rawExt
  const cleanMime = String(contentType).split(';')[0].trim().toLowerCase()
  return MIME_EXT[cleanMime] || '.bin'
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') {
    return res.status(405).json({ status: false, error: 'Method Not Allowed' })
  }

  const clientKey = req.headers['x-api-key']
  if (!process.env.API_SECRET_KEY || clientKey !== process.env.API_SECRET_KEY) {
    return res.status(401).json({ status: false, error: 'Unauthorized: API Key salah' })
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
    const filename = String(body.filename || 'file.bin')
    const contentType = String(body.contentType || 'application/octet-stream')
    const size = Number(body.size || 0)

    const maxBytes = (Number(process.env.MAX_FILE_MB) || 50) * 1024 * 1024
    if (size > maxBytes) {
      return res.status(413).json({
        status: false,
        error: `Ukuran file melebihi batas maksimal ${process.env.MAX_FILE_MB || 50} MB`
      })
    }

    const ext = resolveExt(filename, contentType)
    const shortId = crypto.randomBytes(4).toString('hex')
    const objectKey = `${shortId}${ext}`

    const command = new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: objectKey,
      ContentType: contentType
    })

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 120 })
    const publicBase = String(process.env.PUBLIC_CDN_URL || '').replace(/\/+$/, '')

    return res.status(200).json({
      status: true,
      key: objectKey,
      upload_url: uploadUrl,
      result_url: `${publicBase}/${objectKey}`
    })
  } catch (err) {
    console.error('[TOURL API ERROR]', err)
    return res.status(500).json({ status: false, error: err.message })
  }
}