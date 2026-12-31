import React from 'react'

type AcademySectionProps = {
  utmMedium: 'home' | 'panitia'
}

export default function AcademySection({ utmMedium }: AcademySectionProps) {
  const href = `https://www.pushbike.my.id?utm_source=racepushbike&utm_medium=${utmMedium}`

  return (
    <section className="homepage-editorial-section-shell py-4 md:py-5">
      <div className="mx-auto max-w-[1500px] px-2.5 sm:px-4">
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#d9ceb4] bg-[#fffaf0] px-5 py-4 text-[#1d0d07] shadow-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-100 md:flex-row md:items-center md:px-7 md:py-5">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-black uppercase tracking-[0.14em] text-[#bd3410] dark:text-amber-400">
              Pushbike Academy
            </div>
            <h2 className="m-0 text-lg font-black tracking-tight md:text-xl">
              Untuk Komunitas pushbike seluruh Indonesia?
            </h2>
            <p className="m-0 text-sm font-medium text-[#5c3a2a] dark:text-slate-300">
              Pantau Progres Rider, Atur jadwal latihan, absensi QR, Membership, sampai Kas Komunitas di satu Platform.
            </p>
          </div>
          <a
            href={href}
            target="_blank"
            rel="noopener"
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#bd3410] px-5 py-2.5 text-xs font-black uppercase tracking-[0.06em] text-[#fffaf0] transition hover:bg-[#9a290b] dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
          >
            Cek Pushbike Academy
          </a>
        </div>
      </div>
    </section>
  )
}
