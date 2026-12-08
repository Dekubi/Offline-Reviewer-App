import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  FolderUp,
  Image as ImageIcon,
  Upload,
} from 'lucide-react';
import { exportBackupBundle, importBackupBundle } from '../db/storage';
import {
  importFilesOffline,
  type ImportedDeckResult,
  type ImportProgress,
} from '../lib/pdfImporter';
import type { ExportBundleV1 } from '../types';

interface ImportViewProps {
  onImportComplete: (results: ImportedDeckResult[]) => Promise<void>;
  onBackupRestored: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const ImportView: React.FC<ImportViewProps> = ({
  onImportComplete,
  onBackupRestored,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [summary, setSummary] = useState<ImportedDeckResult[]>([]);

  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const runImport = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setBusy(true);
    setSummary([]);
    try {
      const results = await importFilesOffline(files, (p) => setProgress(p));
      if (results.length > 0) {
        await onImportComplete(results);
        setSummary(results);
        const totalCards = results.reduce((acc, r) => acc + r.cards.length, 0);
        onNotify(`Imported ${results.length} deck(s) with ${totalCards} cards offline!`);
      } else {
        onNotify('No supported PDF or image files found.');
      }
    } catch (err) {
      onNotify(`Import failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const bundle = await exportBackupBundle();
      const json = JSON.stringify(bundle);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `offline-reviewer-backup-${new Date().toISOString().slice(0, 10)}.reviewer.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Exported ${bundle.decks.length} decks & ${bundle.cards.length} cards!`);
    } catch (err) {
      onNotify(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleRestoreBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportBundleV1;
      const stats = await importBackupBundle(parsed);
      await onBackupRestored();
      onNotify(`Restored ${stats.decksImported} deck(s) and ${stats.cardsImported} cards!`);
    } catch (err) {
      onNotify(`Restore failed: ${err instanceof Error ? err.message : 'Invalid backup file'}`);
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Import Quizzes, PDFs & ZIP</h1>
          <p className="page-sub">
            100% offline processing — extracts MCQs, detects yellow/color highlighted answers, and auto-crops embedded equations & diagrams.
          </p>
        </div>
      </div>

      <div
        className={`dropzone ${dragOver ? 'dragover' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!busy) void runImport(e.dataTransfer.files);
        }}
      >
        <div className="row" style={{ justifyContent: 'center', marginBottom: 12, color: 'var(--accent)' }}>
          <FileArchive size={30} />
          <FileText size={30} />
          <ImageIcon size={30} />
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
          Drop your professor&apos;s .zip, .pdf files, or quiz screenshots here
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
          Everything stays strictly on your device (IndexedDB) — nothing is uploaded anywhere.
        </div>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => filesInputRef.current?.click()}
        >
          <FolderUp size={16} /> {busy ? 'Processing Offline...' : 'Select .ZIP, .PDF, or Images'}
        </button>

        <input
          ref={filesInputRef}
          type="file"
          multiple
          accept=".pdf,.zip,image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files) void runImport(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {busy && progress && (
        <div className="card-panel" style={{ marginTop: 16 }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{progress.stage}</span>
            <span className="pill pill-sky">{pct}%</span>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${Math.max(8, pct)}%` }} />
          </div>
        </div>
      )}

      {summary.length > 0 && (
        <div className="card-panel" style={{ marginTop: 16 }}>
          <div className="row" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={18} color="#10b981" />
            <strong>Imported Decks Summary</strong>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {summary.map((item) => (
              <div
                key={item.deck.id}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: '#0d1526',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{item.deck.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {item.deck.subject} • {item.mode === 'mcq' ? 'MCQ Quiz' : 'Auto-Cropped Study Sheet'}
                  </div>
                </div>
                <div className="row">
                  <span className="pill pill-green">{item.cards.length} cards</span>
                  {item.highlightedAnswersDetected > 0 && (
                    <span className="pill pill-warn">
                      {item.highlightedAnswersDetected} highlighted ans
                    </span>
                  )}
                  {item.autoCroppedImages > 0 && (
                    <span className="pill pill-sky">{item.autoCroppedImages} cropped imgs</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card-panel" style={{ marginTop: 22 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Sync Between Windows PC &amp; Android APK</h3>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
          Import your professor&apos;s ZIP on Windows, tweak any crops, then export a single offline{' '}
          <code>.reviewer.json</code> bundle to load directly into the Android APK.
        </p>
        <div className="row">
          <button className="btn btn-sky" onClick={() => void handleExportBackup()}>
            <Download size={15} /> Export Offline Deck Bundle (.reviewer.json)
          </button>
          <button className="btn" onClick={() => backupInputRef.current?.click()}>
            <Upload size={15} /> Restore Deck Bundle
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,.reviewer.json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleRestoreBackup(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </div>
  );
};
