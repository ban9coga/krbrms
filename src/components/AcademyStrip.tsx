'use client'

import { useEffect, useState } from 'react'

export const SHOW_ACADEMY_STRIP = true

const ACADEMY_STRIP_STORAGE_KEY = 'racepushbike_academy_strip_dismissed'
const ACADEMY_STRIP_URL = 'https://www.pushbike.my.id?utm_source=racepushbike&utm_medium=strip'

export default function AcademyStrip() {
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    try {
      if (window.localStorage.getItem(ACADEMY_STRIP_STORAGE_KEY) === '1') {
        setDismissed(true)
      }
    } catch {
      // Ignore storage access errors
    }
  }, [])

  if (!SHOW_ACADEMY_STRIP || dismissed) return null

  const handleClose = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(ACADEMY_STRIP_STORAGE_KEY, '1')
    } catch {
      // Ignore storage access errors
    }
  }

  return (
    <div
      className="relative z-40 flex min-h-[36px] w-full items-center justify-center border-b border-[#d9ceb4] bg-[#1d0d07] px-9 py-1.5 text-center text-xs text-[#fff8e8] dark:border-slate-800 dark:bg-slate-900"
      role="region"
      aria-label="Pengumuman Pushbike Academy"
    >
      <p className="m-0 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-medium leading-tight">
        <span>Pushbike Academy, untuk kelola latihan komunitas.</span>
        <a
          href={ACADEMY_STRIP_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1 font-black text-[#f4c63d] underline-offset-2 hover:underline"
        >
          Lihat <span aria-hidden="true">→</span>
        </a>
      </p>
      <button
        type="button"
        onClick={handleClose}
        aria-label="Tutup pengumuman Pushbike Academy"
        className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold text-[#fff8e8]/75 transition hover:bg-white/10 hover:text-[#fff8e8]"
      >
        ×
      </button>
    </div>
  )
}
