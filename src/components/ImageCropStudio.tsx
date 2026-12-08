import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Crop,
  FileText,
  Layers,
  RotateCw,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  createEmptyCard,
  type Deck,
  type ImageFilterMode,
  type PixelRect,
  type ReviewCard,
} from '../types';
import {
  clampRect,
  computeAutoCropRect,
  cropCanvasToDataUrl,
  detectContentBlocks,
  loadFileOrUrlToCanvas,
  rotateCanvas,
} from '../lib/autoCrop';
import { loadPdfDocument, renderPdfPageToCanvas } from '../lib/pdfImporter';

interface ImageCropStudioProps {
  decks: Deck[];
  defaultDeckId?: string;
  /** When set, immediately attaches the cropped image back to a caller (e.g. Card Editor). */
  directReturnMode?: boolean;
  onCroppedDirect?: (dataUrl: string) => void;
  onSaveSingleCard?: (deckId: string, card: ReviewCard) => Promise<void>;
  onSaveMultipleCards?: (deckId: string, cards: ReviewCard[]) => Promise<void>;
  onNotify: (message: string) => void;
}

type DragKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'draw';

interface DragState {
  kind: DragKind;
  startX: number;
  startY: number;
  originRect: PixelRect;
}

export const ImageCropStudio: React.FC<ImageCropStudioProps> = ({
  decks,
  defaultDeckId,
  directReturnMode = false,
  onCroppedDirect,
  onSaveSingleCard,
  onSaveMultipleCards,
  onNotify,
}) => {
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [cropRect, setCropRect] = useState<PixelRect | null>(null);
  const [detectedBlocks, setDetectedBlocks] = useState<PixelRect[]>([]);
  const [selectedBlockIdx, setSelectedBlockIdx] = useState<number | null>(null);
  const [tolerance, setTolerance] = useState<number>(24);
  const [padding, setPadding] = useState<number>(10);
  const [filterMode, setFilterMode] = useState<ImageFilterMode>('original');
  const [previewUrl, setPreviewUrl] = useState<string>('');

  // Optional PDF browsing directly inside Crop Studio
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfPageNum, setPdfPageNum] = useState<number>(1);
  const [pdfNumPages, setPdfNumPages] = useState<number>(0);

  // Target deck + quick card fields
  const [targetDeckId, setTargetDeckId] = useState<string>(defaultDeckId || decks[0]?.id || '');
  const [attachSlot, setAttachSlot] = useState<'question' | 'answer'>('question');
  const [questionText, setQuestionText] = useState<string>('');
  const [answerText, setAnswerText] = useState<string>('');

  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!targetDeckId && decks.length > 0) {
      setTargetDeckId(decks[0].id);
    }
  }, [decks, targetDeckId]);

  // Draw source canvas into visible display canvas whenever source changes
  useEffect(() => {
    const target = displayCanvasRef.current;
    if (!target || !sourceCanvas) return;
    target.width = sourceCanvas.width;
    target.height = sourceCanvas.height;
    const ctx = target.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(sourceCanvas, 0, 0);
    }
  }, [sourceCanvas]);

  // Recompute live cropped preview whenever cropRect or filter changes
  useEffect(() => {
    if (!sourceCanvas || !cropRect) {
      setPreviewUrl('');
      return;
    }
    const url = cropCanvasToDataUrl(sourceCanvas, cropRect, {
      filter: filterMode,
      maxWidth: 1200,
      quality: 0.86,
    });
    setPreviewUrl(url);
  }, [sourceCanvas, cropRect, filterMode]);

  const runAutoCropOnCanvas = useCallback(
    (canvas: HTMLCanvasElement, tol = tolerance, pad = padding) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const rect = computeAutoCropRect(imgData.data, canvas.width, canvas.height, {
        tolerance: tol,
        padding: pad,
      });
      setCropRect(rect);
      setDetectedBlocks([]);
      setSelectedBlockIdx(null);
    },
    [tolerance, padding]
  );

  const loadImageBlob = useCallback(
    async (file: File | Blob, label: string) => {
      try {
        const canvas = await loadFileOrUrlToCanvas(file);
        setPdfDoc(null);
        setPdfNumPages(0);
        setSourceCanvas(canvas);
        setSourceLabel(label);
        runAutoCropOnCanvas(canvas);
        onNotify(`Loaded & auto-cropped "${label}"`);
      } catch (err) {
        onNotify(`Could not load image: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
    },
    [runAutoCropOnCanvas, onNotify]
  );

  const loadPdfPage = useCallback(
    async (doc: PDFDocumentProxy, pageNum: number, label: string) => {
      const { canvas } = await renderPdfPageToCanvas(doc, pageNum, 1.8);
      setSourceCanvas(canvas);
      setSourceLabel(`${label} — Page ${pageNum}/${doc.numPages}`);
      runAutoCropOnCanvas(canvas);
    },
    [runAutoCropOnCanvas]
  );

  const handleOpenPdf = async (file: File) => {
    try {
      const doc = await loadPdfDocument(await file.arrayBuffer());
      setPdfDoc(doc);
      setPdfNumPages(doc.numPages);
      setPdfPageNum(1);
      await loadPdfPage(doc, 1, file.name);
      onNotify(`Loaded PDF "${file.name}" (${doc.numPages} pages)`);
    } catch (err) {
      onNotify(`Failed to open PDF: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  // Support Ctrl+V image paste anywhere while Crop Studio is open
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void loadImageBlob(blob, `Clipboard ${new Date().toLocaleTimeString()}`);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadImageBlob]);

  const handlePasteButton = async () => {
    try {
      if (!navigator.clipboard?.read) {
        onNotify('Press Ctrl+V to paste a screenshot from clipboard.');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          await loadImageBlob(blob, `Clipboard ${new Date().toLocaleTimeString()}`);
          return;
        }
      }
      onNotify('No image found in clipboard. Take a screenshot first!');
    } catch {
      onNotify('Press Ctrl+V directly to paste an image from clipboard.');
    }
  };

  const handleDetectBlocks = () => {
    if (!sourceCanvas) return;
    const ctx = sourceCanvas.getContext('2d');
    if (!ctx) return;
    const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const blocks = detectContentBlocks(imgData.data, sourceCanvas.width, sourceCanvas.height, {
      tolerance,
      padding,
      minGapPx: Math.max(16, Math.round(sourceCanvas.height * 0.018)),
      minBlockHeight: 28,
      minBlockWidth: 36,
    });
    setDetectedBlocks(blocks);
    if (blocks.length > 0) {
      setSelectedBlockIdx(0);
      setCropRect(blocks[0]);
      onNotify(`Detected ${blocks.length} question/diagram block(s)!`);
    } else {
      onNotify('No separate blocks detected; using full auto-crop.');
    }
  };

  const handleRotate = () => {
    if (!sourceCanvas) return;
    const rotated = rotateCanvas(sourceCanvas, 90);
    setSourceCanvas(rotated);
    runAutoCropOnCanvas(rotated);
  };

  const toCanvasCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = displayCanvasRef.current;
    if (!canvas || !sourceCanvas) return null;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: ((clientX - bounds.left) / bounds.width) * sourceCanvas.width,
      y: ((clientY - bounds.top) / bounds.height) * sourceCanvas.height,
    };
  };

  const startDrag = (kind: DragKind, e: React.PointerEvent) => {
    if (!sourceCanvas) return;
    e.stopPropagation();
    e.preventDefault();
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (!pt) return;
    const origin: PixelRect =
      cropRect ?? { x: pt.x, y: pt.y, width: 1, height: 1 };
    dragRef.current = {
      kind,
      startX: pt.x,
      startY: pt.y,
      originRect: kind === 'draw' ? { x: pt.x, y: pt.y, width: 1, height: 1 } : origin,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !sourceCanvas) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (!pt) return;
    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    const o = drag.originRect;
    const W = sourceCanvas.width;
    const H = sourceCanvas.height;

    let next: PixelRect = o;
    if (drag.kind === 'move') {
      const nx = Math.max(0, Math.min(W - o.width, o.x + dx));
      const ny = Math.max(0, Math.min(H - o.height, o.y + dy));
      next = { x: nx, y: ny, width: o.width, height: o.height };
    } else if (drag.kind === 'draw') {
      const x0 = Math.min(drag.startX, pt.x);
      const y0 = Math.min(drag.startY, pt.y);
      next = {
        x: x0,
        y: y0,
        width: Math.max(12, Math.abs(pt.x - drag.startX)),
        height: Math.max(12, Math.abs(pt.y - drag.startY)),
      };
    } else {
      let x0 = o.x;
      let y0 = o.y;
      let x1 = o.x + o.width;
      let y1 = o.y + o.height;
      if (drag.kind === 'nw' || drag.kind === 'sw') x0 = Math.min(x1 - 16, o.x + dx);
      if (drag.kind === 'ne' || drag.kind === 'se') x1 = Math.max(x0 + 16, o.x + o.width + dx);
      if (drag.kind === 'nw' || drag.kind === 'ne') y0 = Math.min(y1 - 16, o.y + dy);
      if (drag.kind === 'sw' || drag.kind === 'se') y1 = Math.max(y0 + 16, o.y + o.height + dy);
      next = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }

    setCropRect(clampRect(next, W, H));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const handleSaveCurrentCrop = async () => {
    if (!previewUrl) return;
    if (directReturnMode && onCroppedDirect) {
      onCroppedDirect(previewUrl);
      return;
    }
    if (!targetDeckId || !onSaveSingleCard) {
      onNotify('Create or select a deck first.');
      return;
    }
    const card = createEmptyCard(targetDeckId);
    card.questionText = questionText.trim() || sourceLabel || 'Cropped Image Card';
    card.answerText = answerText.trim();
    if (attachSlot === 'question') {
      card.questionImages = [previewUrl];
    } else {
      card.answerImages = [previewUrl];
    }
    card.sourceFile = sourceLabel || undefined;
    await onSaveSingleCard(targetDeckId, card);
    setQuestionText('');
    setAnswerText('');
    onNotify('Saved cropped card to deck!');
  };

  const handleSaveAllBlocks = async () => {
    if (!sourceCanvas || detectedBlocks.length === 0 || !targetDeckId || !onSaveMultipleCards) return;
    const cards: ReviewCard[] = detectedBlocks.map((rect, idx) => {
      const url = cropCanvasToDataUrl(sourceCanvas, rect, {
        filter: filterMode,
        maxWidth: 1300,
        quality: 0.86,
      });
      const card = createEmptyCard(targetDeckId, idx + 1);
      card.questionText = `${sourceLabel || 'Cropped'} — Item ${idx + 1}`;
      card.questionImages = [url];
      card.sourceFile = sourceLabel || undefined;
      return card;
    });
    await onSaveMultipleCards(targetDeckId, cards);
    onNotify(`Added ${cards.length} auto-cropped cards to deck!`);
  };

  const rectPercentStyle = (r: PixelRect) => {
    if (!sourceCanvas) return undefined;
    return {
      left: `${(r.x / sourceCanvas.width) * 100}%`,
      top: `${(r.y / sourceCanvas.height) * 100}%`,
      width: `${(r.width / sourceCanvas.width) * 100}%`,
      height: `${(r.height / sourceCanvas.height) * 100}%`,
    };
  };

  return (
    <div>
      {!directReturnMode && (
        <div className="page-header">
          <div>
            <h1 className="page-title">Auto-Crop Studio</h1>
            <p className="page-sub">
              Add screenshots, photos, or PDF pages — auto-trim borders or auto-split multi-question pages.
            </p>
          </div>
          <div className="row">
            <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={15} /> Add Image
            </button>
            <button className="btn" onClick={() => cameraInputRef.current?.click()}>
              <Camera size={15} /> Camera
            </button>
            <button className="btn" onClick={handlePasteButton}>
              <Clipboard size={15} /> Paste (Ctrl+V)
            </button>
            <button className="btn btn-sky" onClick={() => pdfInputRef.current?.click()}>
              <FileText size={15} /> Crop from PDF
            </button>
          </div>
        </div>
      )}

      {directReturnMode && (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn btn-primary btn-sm" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} /> Pick Image
          </button>
          <button className="btn btn-sm" onClick={() => cameraInputRef.current?.click()}>
            <Camera size={14} /> Camera
          </button>
          <button className="btn btn-sm" onClick={handlePasteButton}>
            <Clipboard size={14} /> Paste
          </button>
          <button className="btn btn-sky btn-sm" onClick={() => pdfInputRef.current?.click()}>
            <FileText size={14} /> From PDF Page
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void loadImageBlob(f, f.name);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void loadImageBlob(f, `Camera ${new Date().toLocaleTimeString()}`);
          e.target.value = '';
        }}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleOpenPdf(f);
          e.target.value = '';
        }}
      />

      {pdfDoc && pdfNumPages > 1 && (
        <div className="card-panel row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{sourceLabel}</span>
          <div className="row">
            <button
              className="btn btn-sm"
              disabled={pdfPageNum <= 1}
              onClick={() => {
                const next = Math.max(1, pdfPageNum - 1);
                setPdfPageNum(next);
                void loadPdfPage(pdfDoc, next, sourceLabel.split(' — Page ')[0]);
              }}
            >
              <ChevronLeft size={14} /> Prev Page
            </button>
            <span className="pill">
              Page {pdfPageNum} / {pdfNumPages}
            </span>
            <button
              className="btn btn-sm"
              disabled={pdfPageNum >= pdfNumPages}
              onClick={() => {
                const next = Math.min(pdfNumPages, pdfPageNum + 1);
                setPdfPageNum(next);
                void loadPdfPage(pdfDoc, next, sourceLabel.split(' — Page ')[0]);
              }}
            >
              Next Page <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="crop-workspace">
        <div>
          <div
            className="crop-stage-wrap"
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (!f) return;
              if (f.name.toLowerCase().endsWith('.pdf')) {
                void handleOpenPdf(f);
              } else if (f.type.startsWith('image/')) {
                void loadImageBlob(f, f.name);
              }
            }}
          >
            {!sourceCanvas ? (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                <Crop size={42} style={{ opacity: 0.55, marginBottom: 10 }} />
                <div style={{ fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>
                  Drop an image or PDF here, paste with Ctrl+V, or tap Add Image
                </div>
                <div style={{ fontSize: 13 }}>
                  Margins are auto-cropped immediately. Drag corners to fine-tune or click Auto-Split Blocks.
                </div>
              </div>
            ) : (
              <div
                ref={shellRef}
                className="crop-canvas-shell"
                onPointerDown={(e) => startDrag('draw', e)}
              >
                <canvas ref={displayCanvasRef} />

                {detectedBlocks.map((b, idx) => (
                  <div
                    key={idx}
                    className={`detected-block-box ${selectedBlockIdx === idx ? 'selected' : ''}`}
                    style={rectPercentStyle(b)}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedBlockIdx(idx);
                      setCropRect(b);
                    }}
                  >
                    <span className="detected-block-tag">#{idx + 1}</span>
                  </div>
                ))}

                {cropRect && (
                  <div
                    className="crop-box"
                    style={rectPercentStyle(cropRect)}
                    onPointerDown={(e) => startDrag('move', e)}
                  >
                    <div className="crop-handle nw" onPointerDown={(e) => startDrag('nw', e)} />
                    <div className="crop-handle ne" onPointerDown={(e) => startDrag('ne', e)} />
                    <div className="crop-handle sw" onPointerDown={(e) => startDrag('sw', e)} />
                    <div className="crop-handle se" onPointerDown={(e) => startDrag('se', e)} />
                  </div>
                )}
              </div>
            )}
          </div>

          {sourceCanvas && (
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => runAutoCropOnCanvas(sourceCanvas)}
              >
                <Wand2 size={14} /> Smart Auto-Crop
              </button>
              <button className="btn btn-sky btn-sm" onClick={handleDetectBlocks}>
                <Layers size={14} /> Auto-Detect Blocks
              </button>
              <button className="btn btn-sm" onClick={handleRotate}>
                <RotateCw size={14} /> Rotate 90°
              </button>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setDetectedBlocks([]);
                  setSelectedBlockIdx(null);
                  setCropRect({
                    x: 0,
                    y: 0,
                    width: sourceCanvas.width,
                    height: sourceCanvas.height,
                  });
                }}
              >
                Reset Full
              </button>
              {cropRect && (
                <span className="pill" style={{ marginLeft: 'auto' }}>
                  {Math.round(cropRect.width)} × {Math.round(cropRect.height)} px
                </span>
              )}
            </div>
          )}
        </div>

        <div className="card-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div className="field-label">Auto-Crop Preview</div>
            {previewUrl ? (
              <div style={{ textAlign: 'center' }}>
                <img src={previewUrl} alt="Cropped preview" className="preview-img" />
              </div>
            ) : (
              <div
                style={{
                  padding: 20,
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  background: '#0d1526',
                  borderRadius: 8,
                }}
              >
                Load an image to see the cropped preview
              </div>
            )}
          </div>

          <div>
            <div className="field-label">
              <Sparkles size={12} style={{ verticalAlign: 'middle' }} /> Scan Enhancement
            </div>
            <div className="row">
              {(['original', 'document', 'high-contrast'] as ImageFilterMode[]).map((mode) => (
                <button
                  key={mode}
                  className={`btn btn-sm ${filterMode === mode ? 'btn-primary' : ''}`}
                  onClick={() => setFilterMode(mode)}
                >
                  {mode === 'original' ? 'Original' : mode === 'document' ? 'Clean Scan' : 'B&W Boost'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="field-label">
              Border Sensitivity: <strong>{tolerance}</strong>
            </label>
            <input
              type="range"
              min={8}
              max={64}
              value={tolerance}
              onChange={(e) => {
                const v = Number(e.target.value);
                setTolerance(v);
                if (sourceCanvas) runAutoCropOnCanvas(sourceCanvas, v, padding);
              }}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label className="field-label">
              Padding: <strong>{padding}px</strong>
            </label>
            <input
              type="range"
              min={0}
              max={36}
              value={padding}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPadding(v);
                if (sourceCanvas) runAutoCropOnCanvas(sourceCanvas, tolerance, v);
              }}
              style={{ width: '100%' }}
            />
          </div>

          {directReturnMode ? (
            <button
              className="btn btn-primary"
              disabled={!previewUrl}
              onClick={handleSaveCurrentCrop}
            >
              <Check size={16} /> Use This Cropped Image
            </button>
          ) : (
            <>
              <div>
                <label className="field-label">Save To Deck</label>
                <select
                  className="select"
                  value={targetDeckId}
                  onChange={(e) => setTargetDeckId(e.target.value)}
                >
                  {decks.length === 0 && <option value="">No decks yet — create one first</option>}
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Attach Image As</label>
                <div className="row">
                  <button
                    className={`btn btn-sm ${attachSlot === 'question' ? 'btn-primary' : ''}`}
                    onClick={() => setAttachSlot('question')}
                  >
                    Question Image
                  </button>
                  <button
                    className={`btn btn-sm ${attachSlot === 'answer' ? 'btn-primary' : ''}`}
                    onClick={() => setAttachSlot('answer')}
                  >
                    Solution Image
                  </button>
                </div>
              </div>

              <div>
                <label className="field-label">Question Prompt (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. Solve for A + 2B"
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label">Answer / Note (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. B. 14.25"
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                />
              </div>

              <button
                className="btn btn-primary"
                disabled={!previewUrl || !targetDeckId}
                onClick={() => void handleSaveCurrentCrop()}
              >
                <Check size={16} /> Save Cropped Card
              </button>

              {detectedBlocks.length > 1 && (
                <button
                  className="btn btn-sky"
                  disabled={!targetDeckId}
                  onClick={() => void handleSaveAllBlocks()}
                >
                  <Layers size={16} /> Add All {detectedBlocks.length} Blocks as Cards
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
