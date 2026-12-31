'use client'

import { appAlert } from '@/src/lib/appDialog'

import Image from 'next/image'
import { useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import ResultStoryCard, {
  generateResultStoryCardPngBlob,
  getResultStoryCardFilename,
  type ResultStoryCardData,
} from '../../../../../components/ResultStoryCard'
import { supabase } from '@/src/lib/supabaseClient'
import type { BusinessSettings } from '../../../../../lib/eventService'

type CategoryItem = {
  id: string
  label: string
  year: number
  year_min?: number
  year_max?: number
  gender: 'BOY' | 'GIRL' | 'MIX'
  enabled: boolean
}

type SummaryRow = {
  batch_index: number
  rider_id: string
  name: string
  no_plate: string
  club: string
  gate_moto1: number | null
  gate_moto2: number | null
  gate_moto3: number | null
  point_moto1: number | null
  point_moto2: number | null
  point_moto3: number | null
  penalty_total: number | null
  total_point: number | null
  rank_point: number | null
  batch_rank?: number | null
  overall_rank?: number | null
  class_label?: string | null
  status?: string | null
}

type Batch = {
  batch_index: number
  rows: SummaryRow[]
}

type StageRow = {
  rider_id: string
  gate: number | null
  name: string
  no_plate: string
  club: string | null
  point: number | null
  penalty_total: number | null
  rank: number | null
  status: 'FINISH' | 'DNF' | 'DNS' | 'DQ' | 'PENDING'
}

type StageGroup = {
  title: string
  moto_id: string
  rows: StageRow[]
}

type SectionFilter = 'ALL' | 'FINALS' | 'ADVANCED' | string

type CategoryRecap = {
  category: CategoryItem
  stages: StageGroup[]
}

type EventMeta = {
  name: string
  location?: string | null
  event_date?: string | null
  event_logo_url?: string | null
  business_settings?: BusinessSettings | null
}

type PenaltyRow = {
  rider_id: string
  rule_code: string | null
  penalty_point: number | null
  approval_status: string | null
  created_at: string | null
}

type BestTeamEntry = {
  rider_id: string
  rider_name: string
  no_plate: string
  raw_club: string
  team_name: string
  category_label: string
  stage_title: string
  rank: number
  awarded_points: number
  status: string
}

type BestTeamRow = {
  team_name: string
  total_points: number
  wins: number
  seconds: number
  thirds: number
  podiums: number
  rider_count: number
  entries: BestTeamEntry[]
}

type BestTeamState = {
  enabled: boolean
  label: string
  scope: 'ALL_FINALS' | 'FINAL_ELITE'
  point_rules: Array<{ rank: number; points: number }>
  club_aliases: Array<{ source: string; target: string }>
  rows: BestTeamRow[]
}

type TieBreakExplanation = {
  stage: string
  rider: { id: string; name: string; plate: string; rank: number }
  comparison_rider: { id: string; name: string; plate: string; rank: number } | null
  deciding_rule: string | null
  is_full_tie: boolean
  criteria: Array<{ label: string; rider: string; comparator: string; resolved: boolean }>
  score_breakdown?: {
    rider: { point: number; penalty: number; total: number; penalty_items: Array<{ label: string; points: number }> }
    comparator: { point: number; penalty: number; total: number; penalty_items: Array<{ label: string; points: number }> } | null
  }
  journey: Array<{ label: string; rank: number | null; point: number | null; status: string | null; current: boolean }>
  history_note: string
  tiebreak_order: string[]
  summary: string
}

const isFinalStage = (stage: StageGroup) => stage.title.trim().toLowerCase().startsWith('final')

export default function ResultsSummaryClient({ eventId }: { eventId: string }) {
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [eventMeta, setEventMeta] = useState<EventMeta | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string>('')
  const [batches, setBatches] = useState<Batch[]>([])
  const [stages, setStages] = useState<StageGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'FINISHED' | 'DNF' | 'DNS' | 'DQ'>('ALL')
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('ALL')
  const [resultView, setResultView] = useState<'QUALIFICATION' | 'STAGES'>('STAGES')
  const [recapCategories, setRecapCategories] = useState<CategoryRecap[]>([])
  const [penaltyMap, setPenaltyMap] = useState<Record<string, PenaltyRow[]>>({})
  const [storyData, setStoryData] = useState<ResultStoryCardData | null>(null)
  const [storyDownloading, setStoryDownloading] = useState(false)
  const [bestTeam, setBestTeam] = useState<BestTeamState | null>(null)
  const [bestTeamLoading, setBestTeamLoading] = useState(false)
  const [tieBreakExplanation, setTieBreakExplanation] = useState<TieBreakExplanation | null>(null)
  const [tieBreakLoading, setTieBreakLoading] = useState<string | null>(null)
  const [tieBreakError, setTieBreakError] = useState<string | null>(null)

  const apiFetch = async (url: string) => {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined })
    const json = await res.json().catch(() => ({}))
    return { res, json }
  }

  const openTieBreakExplanation = async (categoryId: string, stage: StageGroup, row: StageRow) => {
    if (row.rank == null) return
    const requestKey = `${stage.moto_id}:${row.rider_id}`
    setTieBreakLoading(requestKey)
    setTieBreakError(null)
    try {
      const { res, json } = await apiFetch(
        `/api/admin/events/${eventId}/tie-break-explanation?category_id=${encodeURIComponent(categoryId)}&moto_id=${encodeURIComponent(stage.moto_id)}&rider_id=${encodeURIComponent(row.rider_id)}`
      )
      if (!res.ok) throw new Error(json?.error || 'Gagal memuat penjelasan posisi.')
      setTieBreakExplanation(json.data as TieBreakExplanation)
    } catch (error) {
      setTieBreakError(error instanceof Error ? error.message : 'Gagal memuat penjelasan posisi.')
    } finally {
      setTieBreakLoading(null)
    }
  }

  const openQualificationTieBreakExplanation = async (batch: Batch, row: SummaryRow) => {
    if (row.rank_point == null || selectedCategory === 'ALL_CATEGORIES') return
    const requestKey = `qualification:${batch.batch_index}:${row.rider_id}`
    setTieBreakLoading(requestKey)
    setTieBreakError(null)
    try {
      const { res, json } = await apiFetch(
        `/api/admin/events/${eventId}/tie-break-explanation?category_id=${encodeURIComponent(selectedCategory)}&batch_index=${batch.batch_index}&rider_id=${encodeURIComponent(row.rider_id)}`
      )
      if (!res.ok) throw new Error(json?.error || 'Gagal memuat penjelasan posisi.')
      setTieBreakExplanation(json.data as TieBreakExplanation)
    } catch (error) {
      setTieBreakError(error instanceof Error ? error.message : 'Gagal memuat penjelasan posisi.')
    } finally {
      setTieBreakLoading(null)
    }
  }

  const loadEventMeta = async () => {
    try {
      const { res, json } = await apiFetch(`/api/events/${eventId}`)
      if (res.ok) setEventMeta((json.data ?? null) as EventMeta | null)
    } catch {}
  }

  const loadBestTeam = async () => {
    if (!eventId) return
    setBestTeamLoading(true)
    try {
      const { res, json } = await apiFetch(`/api/admin/events/${eventId}/best-team`)
      if (!res.ok) throw new Error(json?.error || 'Gagal memuat best team.')
      setBestTeam((json.data ?? null) as BestTeamState | null)
    } catch {
      setBestTeam(null)
    } finally {
      setBestTeamLoading(false)
    }
  }

  const loadCategories = async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await fetch(`/api/events/${eventId}/categories`)
      const json = await res.json()
      const list = (json.data ?? []) as CategoryItem[]
      const enabled = list.filter((c) => c.enabled)
      enabled.sort((a, b) => (b.year_max ?? b.year) - (a.year_max ?? a.year))
      setCategories(enabled)
      if (!selectedCategory && enabled.length > 0) {
        setSelectedCategory(enabled[0].id)
      }
    } catch {
      setErrorMsg('Gagal memuat kategori.')
    } finally {
      setLoading(false)
    }
  }

  const fetchSummary = async (categoryId: string) => {
    const { res, json } = await apiFetch(
      `/api/admin/events/${eventId}/final-recap?category_id=${encodeURIComponent(categoryId)}`
    )
    if (!res.ok) {
      throw new Error(json?.error || 'Gagal memuat summary.')
    }
      const data = json.data ?? {}
      const rawBatches = (data.batches ?? []) as Array<{ batch_index: number; rows: SummaryRow[] }>
      const rawStages = (data.stages ?? []) as StageGroup[]
      const next = rawBatches.map((b) => ({
        batch_index: b.batch_index,
        rows: (b.rows ?? []).map((row) => ({
          ...row,
          batch_index: b.batch_index,
        })),
      }))
      const nextStages = rawStages.map((stage) => ({
        ...stage,
        rows: [...(stage.rows ?? [])].sort((a, b) => {
          const rankDiff = (a.rank ?? 9999) - (b.rank ?? 9999)
          if (rankDiff !== 0) return rankDiff
          return (a.gate ?? 9999) - (b.gate ?? 9999)
        }),
      }))
    return { batches: next, stages: nextStages }
  }

  const loadSummary = async (categoryId: string) => {
    if (!categoryId) return
    setLoading(true)
    setErrorMsg(null)
    try {
      if (categoryId === 'ALL_CATEGORIES') {
        const groups: CategoryRecap[] = []
        for (const category of categories) {
          const summary = await fetchSummary(category.id)
          groups.push({ category, stages: summary.stages })
        }
        setBatches([])
        setStages(groups.flatMap((group) => group.stages))
        setRecapCategories(groups)
        await loadPenalties([], groups.flatMap((group) => group.stages))
        setSectionFilter('ALL')
        return
      }

      const summary = await fetchSummary(categoryId)
      const category = categories.find((item) => item.id === categoryId)
      const next = summary.batches
      const nextStages = summary.stages
      setBatches(next)
      setStages(nextStages)
      setRecapCategories(category ? [{ category, stages: nextStages }] : [])
      await loadPenalties(next, nextStages)
      if (sectionFilter !== 'ALL') {
        const valid =
          resultView === 'QUALIFICATION'
            ? next.some((b) => String(b.batch_index) === sectionFilter)
            : sectionFilter === 'FINALS' || sectionFilter === 'ADVANCED' || nextStages.some((stage) => stage.moto_id === sectionFilter)
        if (!valid) setSectionFilter('ALL')
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat summary.')
      setBatches([])
      setStages([])
      setRecapCategories([])
    } finally {
      setLoading(false)
    }
  }

  const loadPenalties = async (nextBatches: Batch[], nextStages: StageGroup[] = []) => {
    const riderIds = Array.from(
      new Set([
        ...nextBatches.flatMap((b) => b.rows.map((r) => r.rider_id)),
        ...nextStages.flatMap((stage) => stage.rows.map((r) => r.rider_id)),
      ])
    )
    if (riderIds.length === 0) {
      setPenaltyMap({})
      return
    }
    const { res, json } = await apiFetch(`/api/jury/events/${eventId}/rider-penalties`)
    if (!res.ok) {
      setPenaltyMap({})
      return
    }
    const items = (json?.data ?? []) as Array<{
      rider_id: string
      rule_code: string | null
      penalty_point: number | null
      created_at: string | null
      rider_penalty_approvals?: Array<{ approval_status: string | null }>
    }>
    const grouped: Record<string, PenaltyRow[]> = {}
    for (const row of items) {
      if (!riderIds.includes(row.rider_id)) continue
      if (!grouped[row.rider_id]) grouped[row.rider_id] = []
      grouped[row.rider_id].push({
        rider_id: row.rider_id,
        rule_code: row.rule_code,
        penalty_point: row.penalty_point,
        approval_status: row.rider_penalty_approvals?.[0]?.approval_status ?? null,
        created_at: row.created_at ?? null,
      })
    }
    setPenaltyMap(grouped)
  }

  useEffect(() => {
    if (!eventId) return
    loadEventMeta()
    loadCategories()
    loadBestTeam()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId])

  useEffect(() => {
    if (selectedCategory) {
      loadSummary(selectedCategory)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory])

  const sanitizeFilePart = (value: string) => value.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase()
  const sanitizeSheetName = (value: string, fallback: string) => {
    const cleaned = value.replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim()
    return (cleaned || fallback).slice(0, 31)
  }
  const uniqueSheetName = (workbook: XLSX.WorkBook, value: string, fallback: string) => {
    const base = sanitizeSheetName(value, fallback).slice(0, 28)
    let name = base
    let counter = 2
    while (workbook.SheetNames.includes(name)) {
      const suffix = ` ${counter}`
      name = `${base.slice(0, 31 - suffix.length)}${suffix}`
      counter += 1
    }
    return name
  }

  const matchesSectionFilter = useCallback((stage: StageGroup) => {
    if (sectionFilter === 'ALL') return true
    if (sectionFilter === 'FINALS') return isFinalStage(stage)
    if (sectionFilter === 'ADVANCED') return !isFinalStage(stage)
    return stage.moto_id === sectionFilter
  }, [sectionFilter])

  const exportFinalXlsx = () => {
    const selectedGroups = recapCategories
      .map((group) => ({
        ...group,
        stages: group.stages.filter(matchesSectionFilter),
      }))
      .filter((group) => group.stages.length > 0)

    if (selectedGroups.length === 0) {
      appAlert('Tidak ada hasil final/stage untuk diexport.')
      return
    }

    const workbook = XLSX.utils.book_new()
    let sheetCount = 0
    if (bestTeam?.enabled && bestTeam.rows.length > 0) {
      const bestTeamRows = [
        ['Event', publicEventTitle],
        ['Tipe Rekap', bestTeam.label],
        ['Scope', bestTeam.scope === 'FINAL_ELITE' ? 'Final Elite' : 'Semua Final'],
        ['Lokasi', eventMeta?.location ?? '-'],
        ['Tanggal', eventMeta?.event_date ?? '-'],
        [],
        ['Rank Team', 'Team', 'Total Point', 'Juara 1', 'Juara 2', 'Juara 3', 'Total Podium', 'Jumlah Rider Final'],
        ...bestTeam.rows.map((row, index) => [
          index + 1,
          row.team_name,
          row.total_points,
          row.wins,
          row.seconds,
          row.thirds,
          row.podiums,
          row.rider_count,
        ]),
      ]
      const worksheet = XLSX.utils.aoa_to_sheet(bestTeamRows)
      worksheet['!cols'] = [
        { wch: 12 },
        { wch: 28 },
        { wch: 12 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 14 },
        { wch: 18 },
      ]
      XLSX.utils.book_append_sheet(workbook, worksheet, uniqueSheetName(workbook, bestTeam.label, 'Best Team'))
      sheetCount += 1
    }
    selectedGroups.forEach((group) => {
      group.stages.forEach((stage) => {
        const rows = statusFilter === 'ALL'
          ? stage.rows
          : stage.rows.filter((r) => (statusFilter === 'FINISHED' ? r.status === 'FINISH' : r.status === statusFilter))
        if (rows.length === 0) return

        const sheetRows = [
          ['Event', publicEventTitle],
          ['Kategori', group.category.label],
          ['Final / Stage', stage.title],
          ['Lokasi', eventMeta?.location ?? '-'],
          ['Tanggal', eventMeta?.event_date ?? '-'],
          [],
          ['Gate', 'Nama Peserta', 'No Plat', 'Komunitas', 'Point', 'Penalty', 'Rank', 'Status'],
          ...rows.map((row) => [
            row.gate ?? '',
            row.name ?? '',
            row.no_plate ?? '',
            row.club ?? '',
            row.point ?? '',
            row.penalty_total ?? 0,
            row.rank ?? '',
            row.status === 'FINISH' ? 'FINISHED' : row.status ?? '',
          ]),
        ]
        const worksheet = XLSX.utils.aoa_to_sheet(sheetRows)
        worksheet['!cols'] = [
          { wch: 8 },
          { wch: 32 },
          { wch: 12 },
          { wch: 28 },
          { wch: 10 },
          { wch: 10 },
          { wch: 8 },
          { wch: 14 },
        ]
        const sheetName = uniqueSheetName(workbook, `${group.category.label} ${stage.title}`, `Final ${sheetCount + 1}`)
        XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
        sheetCount += 1
      })
    })

    if (sheetCount === 0) {
      appAlert('Tidak ada data final/stage sesuai filter.')
      return
    }

    const fileBase = [
      sanitizeFilePart(publicBrandName || publicEventTitle || 'rekap'),
      sanitizeFilePart(categoryLabel),
      'hasil_final',
    ].filter(Boolean).join('_')
    XLSX.writeFile(workbook, `${fileBase}.xlsx`)
  }

  const downloadStoryCard = async (data: ResultStoryCardData) => {
    setStoryDownloading(true)
    try {
      const pngBlob = await generateResultStoryCardPngBlob(data)
      const pngUrl = URL.createObjectURL(pngBlob)
      const link = document.createElement('a')
      const fileBase = getResultStoryCardFilename(data)
      link.href = pngUrl
      link.download = `${fileBase}.png`
      link.click()
      URL.revokeObjectURL(pngUrl)
    } catch (err: unknown) {
      appAlert(err instanceof Error ? err.message : 'Gagal download story card.')
    } finally {
      setStoryDownloading(false)
    }
  }


  const business = eventMeta?.business_settings ?? null
  const publicEventTitle = business?.public_event_title?.trim() || eventMeta?.name || 'Rekap Hasil Akhir'
  const publicBrandName = business?.public_brand_name?.trim() || ''
  const operatingCommitteeLabel = business?.operating_committee_label?.trim() || business?.operating_committee_name?.trim() || ''
  const scoringSupportLabel = business?.scoring_support_label?.trim() || business?.scoring_support_name?.trim() || ''
  const eventLogoUrl = eventMeta?.event_logo_url ?? null

  const categoryLabel = useMemo(
    () => selectedCategory === 'ALL_CATEGORIES' ? 'Semua Kategori' : categories.find((c) => c.id === selectedCategory)?.label ?? 'Category',
    [categories, selectedCategory]
  )
  const recapTypeLabel = resultView === 'QUALIFICATION' ? 'Kualifikasi / Batch' : 'Final / Stage Lanjutan'
  const sectionLabel = useMemo(() => {
    if (sectionFilter === 'ALL') return resultView === 'QUALIFICATION' ? 'Semua Batch' : 'Semua Final + Stage'
    if (sectionFilter === 'FINALS') return 'Semua Final'
    if (sectionFilter === 'ADVANCED') return 'Semua Stage Lanjutan'
    if (selectedCategory === 'ALL_CATEGORIES') return 'Final / Stage Terpilih'
    if (resultView === 'QUALIFICATION') return `Batch ${sectionFilter}`
    return stages.find((stage) => stage.moto_id === sectionFilter)?.title ?? 'Final / Stage'
  }, [sectionFilter, resultView, selectedCategory, stages])
  const bestTeamScopeLabel = bestTeam?.scope === 'FINAL_ELITE' ? 'Final Elite saja' : 'Semua final class'

  const createStoryData = (row: SummaryRow): ResultStoryCardData => ({
    eventTitle: publicEventTitle,
    eventBrand: publicBrandName || publicEventTitle,
    eventDate: eventMeta?.event_date ?? null,
    eventLocation: eventMeta?.location ?? null,
    categoryLabel,
    classLabel: row.class_label ?? null,
    riderName: row.name,
    plateNumber: row.no_plate,
    rankNumber: row.rank_point ?? null,
    totalPoint: row.total_point ?? null,
    statusLabel: row.status ?? 'FINISHED',
    operatorLabel: operatingCommitteeLabel || null,
    scoringSupportLabel: scoringSupportLabel || null,
  })

  const createStageStoryData = (row: StageRow, stageTitle: string): ResultStoryCardData => ({
    eventTitle: publicEventTitle,
    eventBrand: publicBrandName || publicEventTitle,
    eventDate: eventMeta?.event_date ?? null,
    eventLocation: eventMeta?.location ?? null,
    categoryLabel,
    classLabel: stageTitle,
    riderName: row.name,
    plateNumber: row.no_plate,
    rankNumber: row.rank ?? null,
    totalPoint: row.point ?? null,
    statusLabel: row.status === 'FINISH' ? 'FINISHED' : row.status,
    operatorLabel: operatingCommitteeLabel || null,
    scoringSupportLabel: scoringSupportLabel || null,
  })

  const renderStageTable = (stage: StageGroup, categoryId: string) => {
    const rows = statusFilter === 'ALL'
      ? stage.rows
      : stage.rows.filter((r) => (statusFilter === 'FINISHED' ? r.status === 'FINISH' : r.status === statusFilter))
    if (rows.length === 0) return null

    return (
      <div key={stage.moto_id} style={{ border: '2px solid #111', borderRadius: 14, background: '#fff' }}>
        <div style={{ padding: '10px 12px', borderBottom: '2px solid #111', fontWeight: 900 }}>
          {stage.title}
        </div>
        <div className="table-mobile-hint" style={{ margin: '8px 12px 0 12px' }}>
          Geser kiri/kanan untuk lihat semua kolom.
        </div>
        <div className="table-scroll-x" style={{ overscrollBehaviorX: 'contain', WebkitOverflowScrolling: 'touch' }}>
          <table className="table-striped" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
            <thead>
              <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
                {['Rank', 'Gate', 'Nama', 'No Plat', 'Komunitas', 'Point', 'Penalty', 'Status', 'Aksi'].map((h) => (
                  <th key={h} style={{ padding: 8, borderBottom: '2px solid #111', fontWeight: 900 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${stage.moto_id}-${row.rider_id}`} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: 8 }}>{row.rank ?? '-'}</td>
                  <td style={{ padding: 8 }}>{row.gate ?? '-'}</td>
                  <td style={{ padding: 8, fontWeight: 800 }}>{row.name}</td>
                  <td style={{ padding: 8 }}>{row.no_plate}</td>
                  <td style={{ padding: 8 }}>{row.club ?? '-'}</td>
                  <td style={{ padding: 8, fontWeight: 900 }}>{row.point ?? '-'}</td>
                  <td style={{ padding: 8 }}>
                    {row.penalty_total ?? '-'}
                    {penaltyMap[row.rider_id]?.length ? (
                      <details style={{ marginTop: 4 }}>
                        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>Detail</summary>
                        <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
                          {penaltyMap[row.rider_id].map((p, idx) => (
                            <div key={`${row.rider_id}-${idx}`} style={{ fontSize: 12 }}>
                              {p.rule_code ?? 'RULE'} | {p.penalty_point ?? 0} | {p.approval_status ?? '-'}
                            </div>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </td>
                  <td style={{ padding: 8 }}>{row.status === 'FINISH' ? 'FINISHED' : row.status}</td>
                  <td style={{ padding: 8 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setStoryData(createStageStoryData(row, stage.title))}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: '2px solid #111',
                        background: '#fbbf24',
                        color: '#111',
                        fontWeight: 900,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => void openTieBreakExplanation(categoryId, stage, row)}
                      disabled={row.rank == null || tieBreakLoading === `${stage.moto_id}:${row.rider_id}`}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: '2px solid #111',
                        background: '#fff',
                        color: '#111',
                        fontWeight: 900,
                        cursor: row.rank == null ? 'not-allowed' : 'pointer',
                        whiteSpace: 'nowrap',
                        opacity: row.rank == null ? 0.5 : 1,
                      }}
                    >
                      {tieBreakLoading === `${stage.moto_id}:${row.rider_id}` ? 'Memuat...' : 'Alasan Rank'}
                    </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  const summary = useMemo(() => {
    if (resultView === 'STAGES') {
      const rows =
        sectionFilter === 'ALL'
          ? recapCategories.flatMap((group) => group.stages.flatMap((stage) => stage.rows))
          : recapCategories.flatMap((group) => group.stages.filter(matchesSectionFilter).flatMap((stage) => stage.rows))
      const filtered = statusFilter === 'ALL'
        ? rows
        : rows.filter((r) => (statusFilter === 'FINISHED' ? r.status === 'FINISH' : r.status === statusFilter))
      if (filtered.length === 0) return { total: 0, avg: 0, top: [] as StageRow[] }
      const validPoints = filtered.map((r) => r.point).filter((v) => v != null) as number[]
      const avg = validPoints.length ? validPoints.reduce((a, b) => a + b, 0) / validPoints.length : 0
      const top = [...filtered]
        .filter((r) => r.rank != null)
        .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999))
        .slice(0, 3)
      return { total: filtered.length, avg, top }
    }

    const rows =
      sectionFilter === 'ALL'
        ? batches.flatMap((b) => b.rows)
        : batches.find((b) => String(b.batch_index) === sectionFilter)?.rows ?? []
    const filtered = statusFilter === 'ALL' ? rows : rows.filter((r) => r.status === statusFilter)
    if (filtered.length === 0) {
      return {
        total: 0,
        avg: 0,
        top: [] as SummaryRow[],
      }
    }
    const total = filtered.length
    const validPoints = filtered.map((r) => r.total_point).filter((v) => v != null) as number[]
    const avg = validPoints.length
      ? validPoints.reduce((a, b) => a + b, 0) / validPoints.length
      : 0
    const top = [...filtered]
      .filter((r) => r.total_point != null)
      .sort((a, b) => (a.total_point ?? 9999) - (b.total_point ?? 9999))
      .slice(0, 3)
    return { total, avg, top }
  }, [sectionFilter, batches, matchesSectionFilter, recapCategories, resultView, statusFilter])

  return (
    <div className="results-root" style={{ maxWidth: 1020 }}>
      <div
        className="results-print-header"
        style={{
          display: 'grid',
          gridTemplateColumns: eventLogoUrl ? '96px 1fr' : '1fr',
          gap: 16,
          alignItems: 'center',
          padding: 16,
          borderRadius: 18,
          border: '2px solid #111',
          background: '#fff',
        }}
      >
        {eventLogoUrl && (
          <div
            style={{
              position: 'relative',
              width: 96,
              height: 96,
              borderRadius: 14,
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              overflow: 'hidden',
            }}
          >
            <Image src={eventLogoUrl} alt="Logo acara" fill sizes="96px" style={{ objectFit: 'contain' }} />
          </div>
        )}
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 950, letterSpacing: '0.12em', color: '#475569', textTransform: 'uppercase' }}>
            Rekap Hasil Akhir
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 950, margin: 0 }}>{publicEventTitle}</h1>
          {publicBrandName && <div style={{ fontWeight: 900 }}>{publicBrandName}</div>}
          <div style={{ color: '#334155', fontWeight: 800 }}>
            {eventMeta?.location ?? '-'}
            {eventMeta?.event_date ? ` | ${eventMeta.event_date}` : ''}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12, fontWeight: 900 }}>
            <span>Kategori: {categoryLabel}</span>
            <span>Tipe Rekap: {recapTypeLabel}</span>
            <span>Filter: {sectionLabel}</span>
            <span>Status: {statusFilter === 'ALL' ? 'Semua Status' : statusFilter === 'FINISHED' ? 'FINISH' : statusFilter}</span>
          </div>
        </div>
      </div>
      {(operatingCommitteeLabel || scoringSupportLabel) && (
        <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {operatingCommitteeLabel && <span style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 800, fontSize: 12 }}>Operating Committee: {operatingCommitteeLabel}</span>}
          {scoringSupportLabel && <span style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 800, fontSize: 12 }}>Scoring Support: {scoringSupportLabel}</span>}
        </div>
      )}

      <div style={{ marginTop: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }} className="no-print">
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value)
              setSectionFilter('ALL')
              if (e.target.value === 'ALL_CATEGORIES') setResultView('STAGES')
            }}
            style={{ padding: '8px 12px', borderRadius: 10, border: '2px solid #111', fontWeight: 800 }}
          >
            <option value="ALL_CATEGORIES">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <div style={{ display: 'inline-flex', overflow: 'hidden', border: '2px solid #111', borderRadius: 10 }}>
            <button
              type="button"
              onClick={() => {
                setResultView('STAGES')
                setSectionFilter('ALL')
              }}
              style={{ padding: '8px 10px', border: 0, background: resultView === 'STAGES' ? '#111' : '#fff', color: resultView === 'STAGES' ? '#fff' : '#111', fontWeight: 900, cursor: 'pointer' }}
            >
              Stage & Final
            </button>
            <button
              type="button"
              disabled={selectedCategory === 'ALL_CATEGORIES'}
              onClick={() => {
                setResultView('QUALIFICATION')
                setSectionFilter('ALL')
              }}
              style={{ padding: '8px 10px', border: 0, borderLeft: '2px solid #111', background: resultView === 'QUALIFICATION' ? '#111' : '#fff', color: resultView === 'QUALIFICATION' ? '#fff' : '#111', fontWeight: 900, cursor: selectedCategory === 'ALL_CATEGORIES' ? 'not-allowed' : 'pointer', opacity: selectedCategory === 'ALL_CATEGORIES' ? 0.45 : 1 }}
            >
              Kualifikasi
            </button>
          </div>
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value as typeof sectionFilter)}
            style={{ padding: '8px 12px', borderRadius: 10, border: '2px solid #111', fontWeight: 800 }}
          >
            <option value="ALL">Semua Final + Stage</option>
            <option value="FINALS">Semua Final</option>
            <option value="ADVANCED">Semua Stage Lanjutan</option>
            {selectedCategory !== 'ALL_CATEGORIES' &&
              stages.map((stage) => (
                <option key={stage.moto_id} value={stage.moto_id}>
                  {stage.title}
                </option>
              ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            style={{ padding: '8px 12px', borderRadius: 10, border: '2px solid #111', fontWeight: 800 }}
          >
            <option value="ALL">Semua Status</option>
            <option value="FINISHED">FINISH</option>
            <option value="DNF">DNF</option>
            <option value="DNS">DNS</option>
            <option value="DQ">DQ</option>
          </select>
          <button
            type="button"
            onClick={() => {
              void loadSummary(selectedCategory)
              void loadBestTeam()
            }}
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              border: '2px solid #111',
              background: '#bfead2',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={exportFinalXlsx}
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              border: '2px solid #111',
              background: '#2ecc71',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            Save as Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              border: '2px solid #111',
              background: '#fff',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            Cetak PDF
          </button>
        </div>

        {bestTeamLoading && (
          <div style={{ padding: 12, border: '2px dashed #111', borderRadius: 12, background: '#fff', fontWeight: 900 }}>
            Loading {bestTeam?.label || 'Best Team'}...
          </div>
        )}
        {!bestTeamLoading && bestTeam?.enabled && (
          <div style={{ display: 'grid', gap: 10, padding: 14, borderRadius: 16, border: '2px solid #111', background: '#f8fafc' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'grid', gap: 4 }}>
                <div style={{ fontSize: 12, fontWeight: 900, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#475569' }}>
                  Leaderboard Tim
                </div>
                <div style={{ fontSize: 22, fontWeight: 950 }}>{bestTeam.label}</div>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#334155' }}>
                  Scope: {bestTeamScopeLabel} | Mapping club: {bestTeam.club_aliases.length}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {bestTeam.point_rules.map((item) => (
                  <span key={`best-team-rule-${item.rank}`} style={{ padding: '6px 10px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, fontWeight: 900 }}>
                    R{item.rank}={item.points}
                  </span>
                ))}
              </div>
            </div>
            {bestTeam.rows.length === 0 ? (
              <div style={{ fontSize: 13, fontWeight: 800, color: '#475569' }}>
                Belum ada hasil final yang bisa dihitung untuk leaderboard tim.
              </div>
            ) : (
              <>
              <div className="table-mobile-hint" style={{ margin: '8px 12px 0 12px' }}>Geser kiri/kanan untuk lihat semua kolom.</div>
              <div role="region" aria-label="Leaderboard tim, geser horizontal untuk melihat kolom lainnya" tabIndex={0} className="table-scroll-x" style={{ overscrollBehaviorX: 'contain', WebkitOverflowScrolling: 'touch' }}>
                <table className="table-striped" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
                  <thead>
                    <tr style={{ background: '#e2e8f0', textAlign: 'left' }}>
                      {['Rank', 'Team', 'Total Point', 'Juara 1', 'Juara 2', 'Juara 3', 'Total Podium', 'Rider Final', 'Detail'].map((header) => (
                        <th key={header} style={{ padding: 8, borderBottom: '2px solid #111', fontWeight: 900 }}>
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {bestTeam.rows.map((row, index) => (
                      <tr key={row.team_name} style={{ borderBottom: '1px solid #dbe4ee' }}>
                        <td style={{ padding: 8, fontWeight: 900 }}>{index + 1}</td>
                        <td style={{ padding: 8, fontWeight: 900 }}>{row.team_name}</td>
                        <td style={{ padding: 8, fontWeight: 900 }}>{row.total_points}</td>
                        <td style={{ padding: 8 }}>{row.wins}</td>
                        <td style={{ padding: 8 }}>{row.seconds}</td>
                        <td style={{ padding: 8 }}>{row.thirds}</td>
                        <td style={{ padding: 8 }}>{row.podiums}</td>
                        <td style={{ padding: 8 }}>{row.rider_count}</td>
                        <td style={{ padding: 8 }}>
                          <details>
                            <summary style={{ cursor: 'pointer', fontWeight: 800 }}>Lihat rider</summary>
                            <div style={{ display: 'grid', gap: 6, paddingTop: 8 }}>
                              {row.entries.map((entry) => (
                                <div key={`${row.team_name}-${entry.rider_id}-${entry.stage_title}`} style={{ fontSize: 12, fontWeight: 700 }}>
                                  {entry.category_label} | {entry.stage_title} | {entry.rider_name} ({entry.no_plate}) | Rank {entry.rank} | +{entry.awarded_points}
                                  {entry.raw_club !== row.team_name ? ` | Club asli: ${entry.raw_club}` : ''}
                                </div>
                              ))}
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gap: 4 }}>
          <div style={{ fontWeight: 900 }}>Kategori: {categoryLabel}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
            Cetak PDF akan memakai logo, identitas event, dan metadata operator/scoring ini.
          </div>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 10,
          }}
        >
          <div style={{ padding: 10, borderRadius: 12, border: '2px solid #111', background: '#fff', fontWeight: 900 }}>
            Total Rider
            <div style={{ fontSize: 18 }}>{summary.total}</div>
          </div>
          <div style={{ padding: 10, borderRadius: 12, border: '2px solid #111', background: '#fff', fontWeight: 900 }}>
            Rata-rata Point
            <div style={{ fontSize: 18 }}>{summary.avg.toFixed(2)}</div>
          </div>
          <div style={{ padding: 10, borderRadius: 12, border: '2px solid #111', background: '#fff', fontWeight: 900 }}>
            Top 3
            <div style={{ fontSize: 12, fontWeight: 800 }}>
              {summary.top.length === 0
                ? '-'
                : summary.top
                    .map((r, idx) => {
                      const point = 'total_point' in r ? r.total_point : r.point
                      return `${idx + 1}. ${r.name} (${point ?? '-'})`
                    })
                    .join(' | ')}
            </div>
          </div>
        </div>

        {loading && (
          <div style={{ padding: 12, border: '2px dashed #111', borderRadius: 12, background: '#fff', fontWeight: 900 }}>
            Loading...
          </div>
        )}
        {!loading && errorMsg && (
          <div style={{ padding: 12, border: '2px solid #b40000', borderRadius: 12, background: '#ffd6d6', fontWeight: 900 }}>
            {errorMsg}
          </div>
        )}
        {!loading && !errorMsg && resultView === 'QUALIFICATION' && batches.length === 0 && (
          <div style={{ padding: 12, border: '2px dashed #111', borderRadius: 12, background: '#fff', fontWeight: 900 }}>
            Belum ada hasil.
          </div>
        )}
        {!loading && !errorMsg && resultView === 'STAGES' && recapCategories.every((group) => group.stages.length === 0) && (
          <div style={{ padding: 12, border: '2px dashed #111', borderRadius: 12, background: '#fff', fontWeight: 900 }}>
            Belum ada final / advanced stage.
          </div>
        )}

        {resultView === 'STAGES' && recapCategories.map((group) => {
          const visibleStages = group.stages.filter(matchesSectionFilter)
          if (visibleStages.length === 0) return null
          return (
            <div key={group.category.id} style={{ display: 'grid', gap: 12 }}>
              <div style={{ padding: '10px 12px', border: '2px solid #111', borderRadius: 14, background: '#eef7ff', fontWeight: 950 }}>
                Kategori: {group.category.label}
              </div>
              {visibleStages.map((stage) => renderStageTable(stage, group.category.id))}
            </div>
          )
        })}

        {resultView === 'QUALIFICATION' && batches.map((batch) => {
          if (sectionFilter !== 'ALL' && String(batch.batch_index) !== sectionFilter) return null
          const rows = statusFilter === 'ALL'
            ? batch.rows
            : batch.rows.filter((r) => r.status === statusFilter)
          if (rows.length === 0) return null
          return (
          <div key={batch.batch_index} style={{ border: '2px solid #111', borderRadius: 14, background: '#fff' }}>
            <div style={{ padding: '10px 12px', borderBottom: '2px solid #111', fontWeight: 900 }}>
              Batch {batch.batch_index}
            </div>
            <div className="table-mobile-hint" style={{ margin: '8px 12px 0 12px' }}>
              Geser kiri/kanan untuk lihat semua kolom.
            </div>
            <div
              className="table-scroll-x"
              style={{
                overscrollBehaviorX: 'contain',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <table className="table-striped" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
                <thead>
                  <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
                    {[
                      'Rank',
                      'Nama',
                      'No Plat',
                      'Gate M1',
                      'Gate M2',
                      'Gate M3',
                      'Point M1',
                      'Point M2',
                      'Point M3',
                      'Penalty',
                      'Total',
                      'Class',
                      'Status',
                      'Aksi',
                    ].map((h) => (
                      <th key={h} style={{ padding: 8, borderBottom: '2px solid #111', fontWeight: 900 }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${batch.batch_index}-${row.rider_id}`} style={{ borderBottom: '1px solid #ddd' }}>
                      <td style={{ padding: 8 }}>{row.batch_rank ?? row.rank_point ?? '-'}</td>
                      <td style={{ padding: 8, fontWeight: 800 }}>{row.name}</td>
                      <td style={{ padding: 8 }}>{row.no_plate}</td>
                      <td style={{ padding: 8 }}>{row.gate_moto1 ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.gate_moto2 ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.gate_moto3 ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.point_moto1 ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.point_moto2 ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.point_moto3 ?? '-'}</td>
                      <td style={{ padding: 8 }}>
                        {row.penalty_total ?? '-'}
                        {penaltyMap[row.rider_id]?.length ? (
                          <details style={{ marginTop: 4 }}>
                            <summary style={{ cursor: 'pointer', fontWeight: 800 }}>Detail</summary>
                            <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
                              {penaltyMap[row.rider_id].map((p, idx) => (
                                <div key={`${row.rider_id}-${idx}`} style={{ fontSize: 12 }}>
                                  {p.rule_code ?? 'RULE'} Ã‚Â· {p.penalty_point ?? 0} Ã‚Â· {p.approval_status ?? '-'}
                                </div>
                              ))}
                            </div>
                          </details>
                        ) : null}
                      </td>
                      <td style={{ padding: 8, fontWeight: 900 }}>{row.total_point ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.class_label ?? '-'}</td>
                      <td style={{ padding: 8 }}>{row.status ?? '-'}</td>
                      <td style={{ padding: 8 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setStoryData(createStoryData(row))}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            border: '2px solid #111',
                            background: '#fbbf24',
                            color: '#111',
                            fontWeight: 900,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void openQualificationTieBreakExplanation(batch, row)}
                          disabled={row.rank_point == null || tieBreakLoading === `qualification:${batch.batch_index}:${row.rider_id}`}
                          style={{ padding: '8px 10px', borderRadius: 10, border: '2px solid #111', background: '#fff', color: '#111', fontWeight: 900, cursor: row.rank_point == null ? 'not-allowed' : 'pointer', opacity: row.rank_point == null ? 0.5 : 1, whiteSpace: 'nowrap' }}
                        >
                          {tieBreakLoading === `qualification:${batch.batch_index}:${row.rider_id}` ? 'Memuat...' : 'Alasan Rank'}
                        </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )
        })}
      </div>
      <div className="print-document">
        <div className={eventLogoUrl ? 'print-doc-header' : 'print-doc-header print-doc-header-no-logo'}>
          {eventLogoUrl && (
            <div className="print-doc-logo">
              <Image src={eventLogoUrl} alt="Logo acara" fill sizes="80px" style={{ objectFit: 'contain' }} />
            </div>
          )}
          <div>
            <div className="print-doc-kicker">Rekap Hasil Akhir</div>
            <div className="print-doc-title">{publicEventTitle}</div>
            {publicBrandName && <div className="print-doc-brand">{publicBrandName}</div>}
            <div className="print-doc-meta">
              Lokasi: {eventMeta?.location ?? '-'} | Tanggal: {eventMeta?.event_date ?? '-'}
            </div>
            <div className="print-doc-meta">
              Kategori: {categoryLabel} | Tipe Rekap: {recapTypeLabel} | Filter: {sectionLabel} | Status:{' '}
              {statusFilter === 'ALL' ? 'Semua Status' : statusFilter === 'FINISHED' ? 'FINISH' : statusFilter}
            </div>
            {(operatingCommitteeLabel || scoringSupportLabel) && (
              <div className="print-doc-meta">
                {operatingCommitteeLabel ? `Operating Committee: ${operatingCommitteeLabel}` : ''}
                {operatingCommitteeLabel && scoringSupportLabel ? ' | ' : ''}
                {scoringSupportLabel ? `Scoring Support: ${scoringSupportLabel}` : ''}
              </div>
            )}
          </div>
        </div>

        {recapCategories.map((group) => {
          const visibleStages = group.stages.filter(matchesSectionFilter)
          if (visibleStages.length === 0) return null
          return (
            <section key={`print-${group.category.id}`} className="print-category-section">
              <h2>Kategori: {group.category.label}</h2>
              {visibleStages.map((stage) => {
                const rows = statusFilter === 'ALL'
                  ? stage.rows
                  : stage.rows.filter((row) => (statusFilter === 'FINISHED' ? row.status === 'FINISH' : row.status === statusFilter))
                if (rows.length === 0) return null
                return (
                  <div key={`print-${stage.moto_id}`} className="print-stage-block">
                    <h3>{stage.title}</h3>
                    <table className="print-results-table">
                      <thead>
                        <tr>
                          <th>Gate</th>
                          <th>Nama Peserta</th>
                          <th>No Plat</th>
                          <th>Komunitas</th>
                          <th>Point</th>
                          <th>Penalty</th>
                          <th>Rank</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={`print-${stage.moto_id}-${row.rider_id}`}>
                            <td>{row.gate ?? '-'}</td>
                            <td>{row.name}</td>
                            <td>{row.no_plate}</td>
                            <td>{row.club ?? '-'}</td>
                            <td>{row.point ?? '-'}</td>
                            <td>{row.penalty_total ?? '-'}</td>
                            <td>{row.rank ?? '-'}</td>
                            <td>{row.status === 'FINISH' ? 'FINISHED' : row.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}
            </section>
          )
        })}

        {bestTeam?.enabled && bestTeam.rows.length > 0 && (
          <section className="print-category-section">
            <h2>{bestTeam.label}</h2>
            <div className="print-doc-meta">Scope: {bestTeamScopeLabel}</div>
            <table className="print-results-table">
              <thead>
                <tr>
                  <th>Rank Team</th>
                  <th>Nama Team</th>
                  <th>Total Point</th>
                  <th>Juara 1</th>
                  <th>Juara 2</th>
                  <th>Juara 3</th>
                  <th>Total Podium</th>
                  <th>Rider Final</th>
                </tr>
              </thead>
              <tbody>
                {bestTeam.rows.map((row, index) => (
                  <tr key={`print-best-team-${row.team_name}`}>
                    <td>{index + 1}</td>
                    <td>{row.team_name}</td>
                    <td>{row.total_points}</td>
                    <td>{row.wins}</td>
                    <td>{row.seconds}</td>
                    <td>{row.thirds}</td>
                    <td>{row.podiums}</td>
                    <td>{row.rider_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
      {(tieBreakExplanation || tieBreakError) && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 81,
            background: 'rgba(15,23,42,0.74)',
            display: 'grid',
            placeItems: 'center',
            padding: 20,
          }}
          onClick={() => {
            setTieBreakExplanation(null)
            setTieBreakError(null)
          }}
        >
          <div
            style={{
              width: 'min(100%, 760px)',
              maxHeight: 'calc(100vh - 40px)',
              overflow: 'auto',
              background: '#fff',
              borderRadius: 20,
              padding: 20,
              display: 'grid',
              gap: 16,
              boxShadow: '0 24px 80px rgba(15,23,42,0.32)',
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 950 }}>Penjelasan Posisi</div>
                {tieBreakExplanation ? (
                  <div style={{ marginTop: 4, color: '#475569', fontWeight: 700 }}>
                    {tieBreakExplanation.stage} | {tieBreakExplanation.rider.name} ({tieBreakExplanation.rider.plate}) | Rank #{tieBreakExplanation.rider.rank}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setTieBreakExplanation(null)
                  setTieBreakError(null)
                }}
                style={{ padding: '8px 12px', borderRadius: 10, border: '2px solid #111', background: '#fff', fontWeight: 900, cursor: 'pointer' }}
              >
                Tutup
              </button>
            </div>
            {tieBreakError ? <div style={{ padding: 12, borderRadius: 12, background: '#fee2e2', color: '#991b1b', fontWeight: 800 }}>{tieBreakError}</div> : null}
            {tieBreakExplanation ? (
              <>
                <div style={{ padding: 16, borderRadius: 14, background: '#ecfdf5', border: '2px solid #059669', display: 'grid', gap: 6 }}>
                  <div style={{ color: '#047857', fontSize: 11, fontWeight: 950, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    Kesimpulan
                  </div>
                  <div style={{ color: '#064e3b', fontWeight: 850, lineHeight: 1.55 }}>
                    {tieBreakExplanation.summary}
                  </div>
                </div>
                {tieBreakExplanation.is_full_tie ? (
                  <div style={{ padding: '8px 12px', borderRadius: 999, width: 'fit-content', background: '#fee2e2', color: '#991b1b', fontSize: 12, fontWeight: 950, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    Nilai Lomba Seri Penuh
                  </div>
                ) : null}
                {tieBreakExplanation.comparison_rider ? (
                  <div style={{ color: '#475569', fontWeight: 700 }}>
                    Dibandingkan dengan rank #{tieBreakExplanation.comparison_rider.rank}: {tieBreakExplanation.comparison_rider.name} ({tieBreakExplanation.comparison_rider.plate}).
                  </div>
                ) : null}
                <div style={{ display: 'grid', gap: 8, padding: 14, borderRadius: 14, background: '#eff6ff', border: '1px solid #93c5fd' }}>
                  <div style={{ fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#1d4ed8' }}>
                    Jalur Rider Sampai Babak Ini
                  </div>
                  <div style={{ display: 'grid', gap: 7 }}>
                    {tieBreakExplanation.journey.map((entry, index) => (
                      <div key={`${entry.label}-${index}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: entry.current ? 900 : 700, color: '#1e3a8a' }}>
                        <span style={{ minWidth: 22, height: 22, display: 'inline-grid', placeItems: 'center', borderRadius: 999, background: entry.current ? '#1d4ed8' : '#bfdbfe', color: entry.current ? '#fff' : '#1e3a8a', fontSize: 11 }}>{index + 1}</span>
                        <span>{entry.label}</span>
                        {entry.rank != null ? <span>Rank #{entry.rank}</span> : null}
                        {entry.point != null ? <span>| Total {entry.point}</span> : null}
                        {entry.status ? <span>| {entry.status}</span> : null}
                        {entry.current ? <span style={{ color: '#047857' }}>| Babak yang sedang dilihat</span> : null}
                      </div>
                    ))}
                  </div>
                  <div style={{ color: '#1e40af', fontSize: 12, fontWeight: 750, lineHeight: 1.45 }}>
                    {tieBreakExplanation.history_note}
                  </div>
                </div>
                {tieBreakExplanation.score_breakdown ? (
                  <div style={{ display: 'grid', gap: 8, padding: 14, borderRadius: 14, background: '#fff7ed', border: '1px solid #fdba74' }}>
                    <div style={{ fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9a3412' }}>
                      Perhitungan Point dan Penalty
                    </div>
                    {[{ label: 'Rider ini', value: tieBreakExplanation.score_breakdown.rider }, ...(tieBreakExplanation.score_breakdown.comparator ? [{ label: 'Rank di atas', value: tieBreakExplanation.score_breakdown.comparator }] : [])].map((entry) => (
                      <div key={entry.label} style={{ color: '#7c2d12', fontSize: 13, fontWeight: 800 }}>
                        <strong>{entry.label}:</strong> Point {entry.value.point} + penalty {entry.value.penalty} = total {entry.value.total}
                        {entry.value.penalty_items.length > 0 ? ` (${entry.value.penalty_items.map((item) => `${item.label} +${item.points}`).join(', ')})` : ''}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 12, borderRadius: 14, background: '#f8fafc', border: '1px solid #cbd5e1' }}>
                  <div style={{ fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#334155' }}>
                    Urutan Tie-Break yang Diperiksa
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {tieBreakExplanation.tiebreak_order.map((rule, index) => (
                      <span key={rule} style={{ padding: '5px 8px', borderRadius: 999, background: '#fff', border: '1px solid #cbd5e1', color: '#334155', fontSize: 11, fontWeight: 800 }}>
                        {index + 1}. {rule}
                      </span>
                    ))}
                  </div>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                        <th style={{ padding: 10, borderBottom: '2px solid #111' }}>Pembanding</th>
                        <th style={{ padding: 10, borderBottom: '2px solid #111' }}>Rider Ini</th>
                        <th style={{ padding: 10, borderBottom: '2px solid #111' }}>Rank Di Atas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tieBreakExplanation.criteria.map((criterion) => (
                        <tr key={criterion.label} style={{ background: criterion.resolved ? '#ecfdf5' : '#fff', borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: 10, fontWeight: criterion.resolved ? 900 : 700 }}>{criterion.label}{criterion.resolved ? ' - pembeda' : ''}</td>
                          <td style={{ padding: 10 }}>{criterion.rider}</td>
                          <td style={{ padding: 10 }}>{criterion.comparator}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ color: '#475569', fontSize: 13, fontWeight: 650 }}>
                  Urutan pembanding mengikuti aturan sistem. Jika semua pembanding sama, urutan teknis dipakai hanya agar daftar tetap stabil.
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
      {storyData && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(15,23,42,0.74)',
            display: 'grid',
            placeItems: 'center',
            padding: 20,
          }}
          onClick={() => setStoryData(null)}
        >
          <div
            style={{
              width: 'min(100%, 920px)',
              maxHeight: 'calc(100vh - 40px)',
              overflow: 'auto',
              background: '#fff',
              borderRadius: 24,
              padding: 20,
              display: 'grid',
              gap: 18,
              boxShadow: '0 24px 80px rgba(15,23,42,0.32)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ display: 'grid', gap: 4 }}>
                <div style={{ fontSize: 22, fontWeight: 950 }}>Story Card Preview</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>
                  Cocok untuk download lalu share ke WhatsApp Story atau Instagram Story.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStoryData(null)}
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  border: '2px solid #111',
                  background: '#fff',
                  fontWeight: 900,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>

            <div className="story-preview-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 360px) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
              <ResultStoryCard data={storyData} />
              <div style={{ display: 'grid', gap: 12 }}>
                <div style={{ padding: 14, borderRadius: 16, border: '2px solid #111', background: '#f8fafc' }}>
                  <div style={{ fontSize: 12, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#475569' }}>
                    Story Info
                  </div>
                  <div style={{ marginTop: 10, display: 'grid', gap: 6, fontWeight: 800 }}>
                    <div>Rider: {storyData.riderName}</div>
                    <div>Category: {storyData.categoryLabel}</div>
                    <div>Class: {storyData.classLabel || '-'}</div>
                    <div>Rank: {storyData.rankNumber != null ? `#${storyData.rankNumber}` : '-'}</div>
                    <div>Total Point: {storyData.totalPoint ?? '-'}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => downloadStoryCard(storyData)}
                    disabled={storyDownloading}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      border: '2px solid #111',
                      background: '#fbbf24',
                      color: '#111',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    {storyDownloading ? 'Generating PNG...' : 'Download PNG'}
                  </button>
                  <button
                    type="button"
                    disabled
                    title="Direct share sedang disiapkan"
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      border: '2px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#64748b',
                      fontWeight: 900,
                      cursor: 'not-allowed',
                      opacity: 0.75,
                    }}
                  >
                    Share Soon
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      <style>
        {`
          .results-print-header {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .print-document {
            display: none;
          }
          @media print {
            .results-root > :not(.print-document) {
              display: none !important;
            }
            .print-document {
              display: block !important;
              color: #111;
              font-family: Arial, sans-serif;
            }
            .no-print { display: none !important; }
            .results-print-header {
              margin-bottom: 14px !important;
              border-color: #111 !important;
            }
            .print-doc-header {
              display: grid;
              grid-template-columns: 88px 1fr;
              gap: 14px;
              align-items: center;
              border-bottom: 3px solid #111;
              padding-bottom: 10px;
              margin-bottom: 14px;
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .print-doc-header-no-logo {
              grid-template-columns: 1fr;
            }
            .print-doc-logo {
              position: relative;
              width: 80px;
              height: 80px;
              border: 1px solid #111;
              border-radius: 8px;
              overflow: hidden;
            }
            .print-doc-kicker {
              font-size: 10px;
              font-weight: 900;
              letter-spacing: 0.14em;
              text-transform: uppercase;
            }
            .print-doc-title {
              font-size: 22px;
              font-weight: 950;
              line-height: 1.05;
            }
            .print-doc-brand {
              font-size: 13px;
              font-weight: 900;
              margin-top: 2px;
            }
            .print-doc-meta {
              font-size: 10px;
              font-weight: 700;
              margin-top: 3px;
            }
            .print-category-section {
              margin-top: 14px;
              break-inside: auto;
            }
            .print-category-section h2 {
              font-size: 15px;
              margin: 0 0 8px;
              padding: 6px 8px;
              border: 2px solid #111;
              background: #eaf4ff;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .print-stage-block {
              margin: 0 0 12px;
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .print-stage-block h3 {
              font-size: 13px;
              margin: 0;
              padding: 6px 8px;
              border: 1px solid #111;
              border-bottom: 0;
              background: #f3f4f6;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .print-results-table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              font-size: 9px;
            }
            .print-results-table th,
            .print-results-table td {
              border: 1px solid #111;
              padding: 4px 5px;
              vertical-align: top;
              word-break: break-word;
            }
            .print-results-table th {
              background: #e5e7eb;
              font-weight: 900;
              text-transform: uppercase;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .print-results-table th:nth-child(1),
            .print-results-table td:nth-child(1),
            .print-results-table th:nth-child(5),
            .print-results-table td:nth-child(5),
            .print-results-table th:nth-child(6),
            .print-results-table td:nth-child(6),
            .print-results-table th:nth-child(7),
            .print-results-table td:nth-child(7) {
              width: 7%;
              text-align: center;
            }
            .print-results-table th:nth-child(2),
            .print-results-table td:nth-child(2) {
              width: 28%;
              font-weight: 800;
            }
            .print-results-table th:nth-child(3),
            .print-results-table td:nth-child(3),
            .print-results-table th:nth-child(8),
            .print-results-table td:nth-child(8) {
              width: 9%;
              text-align: center;
            }
            .print-results-table th:nth-child(4),
            .print-results-table td:nth-child(4) {
              width: 26%;
            }
            html, body {
              background:
                radial-gradient(circle at top left, rgba(251, 191, 36, 0.18), transparent 28%),
                radial-gradient(circle at top right, rgba(16, 185, 129, 0.16), transparent 26%),
                #ffffff !important;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .admin-surface,
            .table-striped,
            .table-striped th,
            .table-striped td {
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .admin-surface {
              box-shadow: none !important;
            }
            @page { margin: 14mm; }
          }
          @media (max-width: 860px) {
            .story-preview-grid {
              grid-template-columns: 1fr;
            }
          }
        `}
      </style>
    </div>
  )
}
