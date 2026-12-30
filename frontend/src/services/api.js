import axios from 'axios'
import { staticApi } from './staticApi.js'

const http = axios.create({ baseURL: '/api' })

export function errorMessage(error) {
  const detail = error.response?.data?.detail
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join('; ')
  if (detail) return detail
  if (!import.meta.env.VITE_STATIC && (!error.response || error.response.status >= 500)) return 'Cannot reach the backend. Is it running on port 8000?'
  return error.message
}

const data = (promise) => promise.then((r) => r.data)

const liveApi = {
  health: () => data(http.get('/health')),
  loadModel: () => data(http.post('/model/load')),
  documents: (params) => data(http.get('/documents', { params })),
  upload: (files, onProgress) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    return data(http.post('/documents/upload', form, {
      onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
    }))
  },
  preview: (id, params) => data(http.get(`/documents/${id}/preview`, { params })),
  rename: (id, name) => data(http.patch(`/documents/${id}`, { name })),
  remove: (id) => data(http.delete(`/documents/${id}`)),
  process: (id) => data(http.post(`/processing/${id}`)),
  processingStatus: (id) => data(http.get(`/processing/${id}/status`)),
  reprocessAll: () => data(http.post('/processing/reprocess-all')),
  downloadUrl: (id) => `/api/documents/${id}/download`,
  search: (body) => data(http.post('/search/semantic', body)),
  history: (params) => data(http.get('/search/history', { params })),
  clearHistory: () => data(http.delete('/search/history')),
  graph: (params) => data(http.get('/graph', { params })),
  documentGraph: (id) => data(http.get(`/graph/document/${id}`)),
  node: (id) => data(http.get(`/graph/node/${encodeURIComponent(id)}`)),
  relationshipList: (params) => data(http.get('/graph/relationships', { params })),
  rebuildGraph: () => data(http.post('/graph/rebuild')),
  related: (id) => data(http.get(`/relationships/document/${id}`)),
  topics: (params) => data(http.get('/topics', { params })),
  topicDocuments: (id) => data(http.get(`/topics/${id}/documents`)),
  dashboard: () => data(http.get('/analytics/dashboard')),
  documentAnalytics: () => data(http.get('/analytics/documents')),
  embeddingAnalytics: () => data(http.get('/analytics/embeddings')),
  settings: () => data(http.get('/settings')),
  saveSettings: (body) => data(http.put('/settings', body)),
}

// VITE_STATIC=1 builds the published, view-only website
export const api = import.meta.env.VITE_STATIC ? staticApi : liveApi
