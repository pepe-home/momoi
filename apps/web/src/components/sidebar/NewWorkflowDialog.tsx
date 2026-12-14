// NewWorkflowDialog —— 侧边栏「新工作流」统一入口：先选**模式**，再填内容。
//   · 群组会话：至少 2 个 Agent（与既有群聊一致，走草稿态，首条消息时才落库）
//   · 世界模拟：至少 1 个 Agent + 法则（可选）——同步落库即就绪。
//     世界不需要描述：Agent 的人设本身就是身份，法则就是约束，
//     额外描述反而稀释法则。
//
// 对话框产出的是「配置」，由调用方保存为草稿；会话在第一条消息发出时才建立。
// 再次打开时回填上次保存的配置，便于继续修改。
//
// 选择跨模式共享：选完 3 个 Agent 再切模式仍保留，只是阈值变了。
// 提交失败保持对话框打开并保留已输入的内容 —— 因一次瞬时 500 丢掉
// 用户刚写的内容是不可接受的。

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorldStateDef } from '@momoi/shared/types'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { Loading } from '../ui/spinner'
import { AgentPickerList, type AgentBrief } from './AgentPickerList'
import { WorldStatesFields, normalizeStates } from './WorldStatesFields'
import { errT } from '../../i18n'

export type WorkflowMode = 'group' | 'world'

const GROUP_MIN_AGENTS = 2
const WORLD_MIN_AGENTS = 1
const LAWS_LIMIT = 2000

export interface WorldDraft {
  laws: string
  states: WorldStateDef[]
}

/** 对话框保存出的完整配置（草稿态持有一份，供回填与「已配置」标记） */
export interface WorkflowConfig {
  mode: WorkflowMode
  agentIds: string[]
  laws: string
  states: WorldStateDef[]
}

interface NewWorkflowDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  agents: AgentBrief[]
  agentsLoading: boolean
  /** 已保存的配置：再次打开时回填 */
  initial?: WorkflowConfig | null
  onConfirmGroup: (agentIds: string[]) => Promise<void>
  onConfirmWorld: (agentIds: string[], draft: WorldDraft) => Promise<void>
}

export function NewWorkflowDialog({
  open,
  onOpenChange,
  agents,
  agentsLoading,
  initial,
  onConfirmGroup,
  onConfirmWorld,
}: NewWorkflowDialogProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<WorkflowMode>('group')
  const [selected, setSelected] = useState<string[]>([])
  const [laws, setLaws] = useState('')
  const [states, setStates] = useState<WorldStateDef[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  // 每次打开回填已保存的配置（打开瞬间的快照，不随 initial 变更重填）
  useEffect(() => {
    if (!open) return
    setMode(initial?.mode ?? 'group')
    setSelected(initial?.agentIds ?? [])
    setLaws(initial?.laws ?? '')
    setStates(initial?.states ?? [])
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const reset = () => {
    setMode('group')
    setSelected([])
    setLaws('')
    setStates([])
    setSubmitting(false)
    setError('')
  }

  const close = (next: boolean) => {
    if (submitting) return
    if (!next) reset()
    onOpenChange(next)
  }

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const minAgents = mode === 'group' ? GROUP_MIN_AGENTS : WORLD_MIN_AGENTS
  const enoughAgents = selected.length >= minAgents
  const canSubmit = enoughAgents && !submitting

  const hint = !enoughAgents
    ? t(mode === 'group' ? 'workflow.groupHint' : 'workflow.worldHint')
    : ''

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setError('')
    try {
      if (mode === 'group') {
        await onConfirmGroup(selected)
      } else {
        await onConfirmWorld(selected, { laws: laws.trim(), states: normalizeStates(states) })
      }
      reset()
      onOpenChange(false)
    } catch (err) {
      setError(errT(err) || t('workflow.failed'))
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('workflow.configTitle')}</DialogTitle>
          {/* 配置的身份一眼可见：模式 + 已选 Agent 数 */}
          <p className="text-xs text-muted-foreground tabular-nums">
            {t('workflow.modeAndAgents', {
              mode: t(mode === 'group' ? 'workflow.modeGroup' : 'workflow.modeWorld'),
              count: selected.length,
            })}
          </p>
        </DialogHeader>

        {/* 模式选择 */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-foreground/[0.06] p-1">
          {(['group', 'world'] as WorkflowMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={submitting}
              onClick={() => setMode(m)}
              className={`rounded-md py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
                mode === m ? 'bg-(--inset-bg) shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t(m === 'group' ? 'workflow.modeGroup' : 'workflow.modeWorld')}
            </button>
          ))}
        </div>

        {agentsLoading ? (
          <Loading className="py-8" />
        ) : (
          <div className="space-y-4">

            <div className="space-y-2">
              <div className="text-sm font-medium">{t('workflow.selectAgents')}</div>
              <AgentPickerList agents={agents} selected={selected} onToggle={toggle} disabled={submitting} />
            </div>

            {mode === 'world' && (
              <>
                <div className="space-y-2">
                  <div className="text-sm font-medium">{t('workflow.worldLaws')}</div>
                  <Textarea
                    value={laws}
                    onChange={(e) => setLaws(e.target.value)}
                    rows={4}
                    maxLength={LAWS_LIMIT}
                    disabled={submitting}
                    placeholder={t('workflow.lawsPlaceholder')}
                  />
                  <p className="text-xs text-muted-foreground leading-relaxed">{t('workflow.worldLawsHint')}</p>
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium">{t('workflow.worldStates')}</div>
                  <WorldStatesFields value={states} onChange={setStates} disabled={submitting} />
                  <p className="text-xs text-muted-foreground leading-relaxed">{t('workflow.worldStatesHint')}</p>
                </div>
              </>
            )}
          </div>
        )}

        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        {error && <p className="text-xs text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={() => close(false)} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          {/* 底部按钮是「保存」：对话框只产出配置，会话在用户发出第一条消息时才建立 */}
          <Button className="flex-1" disabled={!canSubmit} onClick={submit}>
            {submitting ? t('common.saving') : t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}