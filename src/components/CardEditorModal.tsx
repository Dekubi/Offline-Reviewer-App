import React, { useState } from 'react';
import { Check, ClipboardPaste, Crop, ExternalLink, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { makeId, type ChoiceOption, type CropTargetSlot, type ReviewCard } from '../types';
import { ImageCropStudio } from './ImageCropStudio';
import { askGeminiWeb, checkAgainstKey, loadSolverSettings, readCopiedSolution, solveCard } from '../lib/solver';

interface CardEditorModalProps {
  card: ReviewCard;
  onSave: (updated: ReviewCard) => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const CHOICE_LABELS = ['A', 'B', 'C', 'D', 'E'];

export const CardEditorModal: React.FC<CardEditorModalProps> = ({
  card,
  onSave,
  onClose,
  onNotify,
}) => {
  const [questionText, setQuestionText] = useState(card.questionText);
  const [questionImages, setQuestionImages] = useState<string[]>(card.questionImages);
  const [choices, setChoices] = useState<ChoiceOption[]>(card.choices);
  const [answerText, setAnswerText] = useState(card.answerText);
  const [answerImages, setAnswerImages] = useState<string[]>(card.answerImages);
  const [cropSlot, setCropSlot] = useState<CropTargetSlot | null>(null);
  const [solution, setSolution] = useState(card.solution ?? '');
  const [solving, setSolving] = useState(false);
  const solverReady = loadSolverSettings().provider !== 'none';
  const draft = (): ReviewCard => ({ ...card, questionText, questionImages, choices });

  const handleAutoSolve = async () => {
    setSolving(true);
    try {
      setSolution(await solveCard(draft(), loadSolverSettings()));
    } catch (err) {
      onNotify(`Solve failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSolving(false);
    }
  };

  const [askedGemini, setAskedGemini] = useState(false);
  const handlePasteSolution = async () => {
    const text = await readCopiedSolution(draft());
    if (text) setSolution(text);
    else onNotify('Copy the answer in Gemini first, or long-press the box below and Paste.');
  };

  const handleAskGemini = async () => {
    setAskedGemini(true);
    try {
      await askGeminiWeb(draft());
      onNotify('Question copied. Paste it into Gemini, then paste the solution here.');
    } catch (err) {
      onNotify(`Could not open Gemini: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAddChoice = () => {
    const label = CHOICE_LABELS[choices.length] ?? String(choices.length + 1);
    setChoices([
      ...choices,
      { id: makeId('opt'), label, text: '', isCorrect: choices.length === 0 },
    ]);
  };

  const handleCroppedImage = (dataUrl: string) => {
    if (!cropSlot) return;
    if (cropSlot.kind === 'question') {
      setQuestionImages((prev) => [...prev, dataUrl]);
    } else if (cropSlot.kind === 'answer') {
      setAnswerImages((prev) => [...prev, dataUrl]);
    } else if (cropSlot.kind === 'choice') {
      setChoices((prev) =>
        prev.map((c) => (c.id === cropSlot.choiceId ? { ...c, imageDataUrl: dataUrl } : c))
      );
    }
    setCropSlot(null);
    onNotify('Attached auto-cropped image!');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      ...card,
      questionText: questionText.trim() || 'Image Question',
      questionImages,
      choices,
      answerText: answerText.trim(),
      answerImages,
      solution: solution.trim() || undefined,
      solutionCheck: solution.trim() ? checkAgainstKey(draft(), solution) : undefined,
      updatedAt: Date.now(),
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: cropSlot ? 'min(1040px, 98vw)' : 'min(760px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>
            {cropSlot ? 'Auto-Crop Image for Card' : 'Edit Reviewer Card'}
          </h2>
          <button
            className="btn btn-sm"
            onClick={() => (cropSlot ? setCropSlot(null) : onClose())}
          >
            <X size={15} /> {cropSlot ? 'Back to Card' : 'Close'}
          </button>
        </div>

        {cropSlot ? (
          <ImageCropStudio
            decks={[]}
            directReturnMode
            onCroppedDirect={handleCroppedImage}
            onNotify={onNotify}
          />
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label className="field-label">Question Text</label>
              <textarea
                className="textarea"
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Type or paste the question..."
              />
            </div>

            <div>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="field-label" style={{ margin: 0 }}>Question Images</span>
                <button
                  type="button"
                  className="btn btn-sky btn-sm"
                  onClick={() => setCropSlot({ kind: 'question' })}
                >
                  <Crop size={14} /> Add & Auto-Crop Image
                </button>
              </div>
              {questionImages.length > 0 && (
                <div className="row" style={{ gap: 10 }}>
                  {questionImages.map((src, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                      <img src={src} alt={`Question ${idx + 1}`} className="preview-img" style={{ maxHeight: 130 }} />
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        style={{ position: 'absolute', top: 4, right: 4, padding: '3px 6px', minHeight: 24 }}
                        onClick={() => setQuestionImages((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="field-label" style={{ margin: 0 }}>Multiple-Choice Options (optional)</span>
                <button type="button" className="btn btn-sm" onClick={handleAddChoice}>
                  <Plus size={14} /> Add Choice
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {choices.map((ch) => (
                  <div
                    key={ch.id}
                    className="card-panel"
                    style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <div className="row">
                      <button
                        type="button"
                        className={`btn btn-sm ${ch.isCorrect ? 'btn-primary' : ''}`}
                        title="Mark as correct answer"
                        onClick={() =>
                          setChoices((prev) =>
                            prev.map((c) => (c.id === ch.id ? { ...c, isCorrect: !c.isCorrect } : c))
                          )
                        }
                      >
                        <Check size={13} /> {ch.label}
                      </button>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        value={ch.text}
                        placeholder={`Choice ${ch.label} text (or attach cropped image)`}
                        onChange={(e) =>
                          setChoices((prev) =>
                            prev.map((c) => (c.id === ch.id ? { ...c, text: e.target.value } : c))
                          )
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sky btn-sm"
                        title="Add cropped image for this choice"
                        onClick={() => setCropSlot({ kind: 'choice', choiceId: ch.id })}
                      >
                        <Crop size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setChoices((prev) => prev.filter((c) => c.id !== ch.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    {ch.imageDataUrl && (
                      <div className="row">
                        <img
                          src={ch.imageDataUrl}
                          alt={`Choice ${ch.label}`}
                          className="preview-img"
                          style={{ maxHeight: 90 }}
                        />
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() =>
                            setChoices((prev) =>
                              prev.map((c) => (c.id === ch.id ? { ...c, imageDataUrl: undefined } : c))
                            )
                          }
                        >
                          Remove Image
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="field-label">Answer / Worked Solution Notes</label>
              <textarea
                className="textarea"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Formula, step-by-step solution, or explanation..."
              />
            </div>

            <div>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="field-label" style={{ margin: 0 }}>Answer / Solution Images</span>
                <button
                  type="button"
                  className="btn btn-sky btn-sm"
                  onClick={() => setCropSlot({ kind: 'answer' })}
                >
                  <Crop size={14} /> Add & Auto-Crop Solution Image
                </button>
              </div>
              {answerImages.length > 0 && (
                <div className="row" style={{ gap: 10 }}>
                  {answerImages.map((src, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                      <img src={src} alt={`Answer ${idx + 1}`} className="preview-img" style={{ maxHeight: 130 }} />
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        style={{ position: 'absolute', top: 4, right: 4, padding: '3px 6px', minHeight: 24 }}
                        onClick={() => setAnswerImages((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="field-label" style={{ margin: 0 }}>Step-by-step Solution</span>
                <div className="row">
                  <button type="button" className="btn btn-sm" onClick={() => void handleAskGemini()}>
                    <ExternalLink size={14} /> Ask Gemini
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${askedGemini ? 'btn-primary' : ''}`}
                    onClick={() => void handlePasteSolution()}
                  >
                    <ClipboardPaste size={14} /> Paste solution
                  </button>
                  {solverReady && (
                    <button type="button" className="btn btn-sky btn-sm" disabled={solving} onClick={() => void handleAutoSolve()}>
                      <Sparkles size={14} /> {solving ? 'Solving…' : 'Auto-solve'}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                className="textarea"
                value={solution}
                onChange={(e) => setSolution(e.target.value)}
                placeholder="Paste or write the worked solution. End with FINAL ANSWER: <letter> to check it against the key."
              />
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                <Check size={15} /> Save Card
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
