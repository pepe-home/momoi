import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X, Send, Check } from 'lucide-react'
import type { AskUserQuestion } from '@momoi/shared/types'

interface QuestionBarProps {
  questions: AskUserQuestion[]
  onAnswer: (answer: string, selectedOptions?: string[]) => void
  onSkip: () => void
}

export function QuestionBar({ questions, onAnswer, onSkip }: QuestionBarProps) {
  const { t } = useTranslation()
  const [selectedOptions, setSelectedOptions] = useState<Record<number, string[]>>({})
  const [freeText, setFreeText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = () => {
    const allSelected: string[] = []
    for (const q of questions) {
      const idx = questions.indexOf(q)
      const sel = selectedOptions[idx] || []
      if (sel.length > 0) allSelected.push(...sel)
    }
    const answer = allSelected.length > 0
      ? allSelected.join(', ')
      : freeText.trim()

    if (!answer) return
    setSubmitting(true)
    onAnswer(answer, allSelected.length > 0 ? allSelected : undefined)
  }

  const handleSkip = () => {
    setSubmitting(true)
    onSkip()
  }

  const toggleOption = (questionIdx: number, optionLabel: string, multiSelect: boolean) => {
    setSelectedOptions((prev) => {
      const current = prev[questionIdx] || []
      if (multiSelect) {
        if (current.includes(optionLabel)) {
          return { ...prev, [questionIdx]: current.filter((o) => o !== optionLabel) }
        }
        return { ...prev, [questionIdx]: [...current, optionLabel] }
      }
      return { ...prev, [questionIdx]: [optionLabel] }
    })
  }

  const hasSelection = Object.values(selectedOptions).some((s) => s.length > 0)
  const canSubmit = hasSelection || freeText.trim().length > 0

  return (
    <div className="animate-slide-up border-t border-border/50 bg-(--inset-bg) px-4 py-3 backdrop-blur-xl">
      <div className="mx-auto max-w-3xl">
        {questions.map((q, qi) => (
          <div key={qi} className="mb-3 last:mb-0">
            {/* Header chip */}
            {q.header && (
              <span className="mb-2 inline-block rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {q.header}
              </span>
            )}

            {/* Question text */}
            <p className="mb-2 text-sm font-medium text-foreground">{q.question}</p>

            {/* Options */}
            {q.options && q.options.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {q.options.map((opt, oi) => {
                  const isSelected = (selectedOptions[qi] || []).includes(opt.label)
                  return (
                    <button
                      key={oi}
                      onClick={() => toggleOption(qi, opt.label, q.multiSelect)}
                      disabled={submitting}
                      aria-pressed={isSelected}
                      className={`
                        inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors
                        ${isSelected
                          ? 'border-transparent bg-primary font-medium text-primary-foreground shadow-[0_10px_24px_-16px_hsl(var(--primary)/0.95)]'
                          : 'bg-(--chip-bg) text-foreground hover:bg-(--chip-hover)'
                        }
                        ${submitting ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}
                      `}
                      style={isSelected ? undefined : { borderColor: 'var(--chip-border)' }}
                      title={opt.description}
                    >
                      {isSelected && q.multiSelect && <Check className="h-3 w-3" />}
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Free-form input */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                placeholder={t('chat.askUser.placeholder', '输入你的回答...')}
                disabled={submitting}
                className="h-10 flex-1 rounded-xl border border-input bg-(--inset-bg) px-3.5 text-sm text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/35 disabled:opacity-50"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canSubmit) handleSubmit()
                }}
              />
            </div>
          </div>
        ))}

        {/* Action buttons */}
        <div className="mt-3 flex items-center justify-between">
          <button
            onClick={handleSkip}
            disabled={submitting}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <X className="h-3 w-3" />
            {t('chat.askUser.skip', '跳过')}
          </button>

          <button
            onClick={handleSubmit}
            disabled={!canSubmit || submitting}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground shadow-[0_12px_26px_-16px_hsl(var(--primary)/0.95)] transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Send className="h-3 w-3" />
            )}
            {t('chat.askUser.submit', '提交')}
          </button>
        </div>
      </div>
    </div>
  )
}
