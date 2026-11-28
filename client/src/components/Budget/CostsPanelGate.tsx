import { useCallback, useEffect, useState } from 'react'
import { EyeOff, Eye } from 'lucide-react'
import { budgetApi } from '../../api/client'
import { useTranslation } from '../../i18n'
import { useAuthStore } from '../../store/authStore'
import { useTripStore } from '../../store/tripStore'
import { useToast } from '../shared/Toast'
import CostsPanel from './CostsPanel'

type Member = { id: number; username: string }

interface Props {
  tripId: number | string
  tripMembers?: Member[]
}

/**
 * The Costs tab behind the owner's "who can see costs" setting.
 *
 * A member the owner hid costs from is refused by the server (403 on the Costs routes); this
 * asks once and shows a plain notice instead of a panel full of failed loads. The owner gets
 * a list of the other members with a switch each, saved as they flip it.
 */
export default function CostsPanelGate({ tripId, tripMembers = [] }: Props) {
  const { t } = useTranslation()
  const toast = useToast()
  const trip = useTripStore((s) => s.trip)
  const me = useAuthStore((s) => s.user)
  const isOwner = !!trip && !!me && trip.user_id === me.id

  const [state, setState] = useState<'checking' | 'ok' | 'hidden'>('checking')
  const [hiddenIds, setHiddenIds] = useState<number[]>([])
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setState('checking')
    budgetApi
      .list(tripId)
      .then(() => { if (!cancelled) setState('ok') })
      .catch((err: { response?: { status?: number } }) => {
        // Only a 403 means "hidden"; anything else is left to the panel's own error handling.
        if (!cancelled) setState(err?.response?.status === 403 ? 'hidden' : 'ok')
      })
    return () => { cancelled = true }
  }, [tripId])

  useEffect(() => {
    if (!isOwner) return
    let cancelled = false
    budgetApi.getVisibility(tripId).then((r: { hidden_user_ids: number[] }) => {
      if (!cancelled) setHiddenIds(r.hidden_user_ids ?? [])
    }).catch(() => {})
    return () => { cancelled = true }
  }, [tripId, isOwner])

  const toggle = useCallback(async (userId: number) => {
    const next = hiddenIds.includes(userId) ? hiddenIds.filter((id) => id !== userId) : [...hiddenIds, userId]
    const before = hiddenIds
    setHiddenIds(next)
    try {
      const r = await budgetApi.setVisibility(tripId, next)
      setHiddenIds(r.hidden_user_ids ?? next)
    } catch {
      setHiddenIds(before)
      toast.error(t('costs.visibility.saveFailed'))
    }
  }, [hiddenIds, tripId, toast, t])

  if (state === 'checking') return null

  if (state === 'hidden') {
    return (
      <div role="status" style={{ maxWidth: 520, margin: '64px auto', padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
        <EyeOff size={28} aria-hidden style={{ marginBottom: 12 }} />
        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('costs.visibility.hiddenTitle')}</div>
        <div className="text-body">{t('costs.visibility.hiddenBody')}</div>
      </div>
    )
  }

  const others = tripMembers.filter((m) => m.id !== trip?.user_id)

  return (
    <>
      {isOwner && others.length > 0 && (
        <div style={{ padding: '12px 16px 0' }}>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="text-caption"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'none', border: 0, cursor: 'pointer', color: 'var(--text-muted)', fontFamily: 'inherit', padding: 0 }}
          >
            {hiddenIds.length > 0 ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
            {hiddenIds.length > 0
              ? t('costs.visibility.summaryHidden')
              : t('costs.visibility.summaryAll')}
          </button>
          {open && (
            <div style={{ marginTop: 8, padding: 12, borderRadius: 10, border: '1px solid var(--border-faint)', background: 'var(--bg-card)' }}>
              <div className="text-caption" style={{ color: 'var(--text-muted)', marginBottom: 8 }}>{t('costs.visibility.hint')}</div>
              {others.map((m) => {
                const canSee = !hiddenIds.includes(m.id)
                return (
                  <label className="text-body" key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', color: 'var(--text-primary)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={canSee} onChange={() => toggle(m.id)} />
                    <span>{m.username}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>
      )}
      <CostsPanel tripId={tripId as number} tripMembers={tripMembers as never} />
    </>
  )
}
