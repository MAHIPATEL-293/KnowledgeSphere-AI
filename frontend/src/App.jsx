import { Route, Routes } from 'react-router-dom'
import AppLayout from './layouts/AppLayout.jsx'
import Analytics from './pages/Analytics.jsx'
import Dashboard from './pages/Dashboard.jsx'
import DocumentLibrary from './pages/DocumentLibrary.jsx'
import DocumentPreview from './pages/DocumentPreview.jsx'
import GraphExplorer from './pages/GraphExplorer.jsx'
import Relationships from './pages/Relationships.jsx'
import SemanticSearch from './pages/SemanticSearch.jsx'
import Settings from './pages/Settings.jsx'
import Topics from './pages/Topics.jsx'
import Upload from './pages/Upload.jsx'
import { Empty } from './components/ui.jsx'

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="documents" element={<DocumentLibrary />} />
        <Route path="documents/:id" element={<DocumentPreview />} />
        <Route path="upload" element={<Upload />} />
        <Route path="search" element={<SemanticSearch />} />
        <Route path="graph" element={<GraphExplorer />} />
        <Route path="relationships" element={<Relationships />} />
        <Route path="topics" element={<Topics />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Empty title="Page not found" />} />
      </Route>
    </Routes>
  )
}
