'use client'

import { useEffect, useState } from 'react'

type InstallChoice = { outcome: 'accepted' | 'dismissed'; platform: string }
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<InstallChoice>
}

export default function PwaInstallInvite() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState<boolean | null>(null)
  const [showInstructions, setShowInstructions] = useState(false)
  const [isDismissed, setIsDismissed] = useState(false)

  useEffect(() => {
    const standaloneMedia = window.matchMedia('(display-mode: standalone)')
    const checkInstalled = () => {
      return standaloneMedia.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    }

    const isInstalledAlready = checkInstalled()
    window.setTimeout(() => setIsInstalled(isInstalledAlready), 0)

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const handleInstalled = () => {
      setIsInstalled(true)
      setInstallPrompt(null)
      setShowInstructions(false)
    }

    if (!isInstalledAlready) {
      window.addEventListener('beforeinstallprompt', handleBeforeInstall)
      window.addEventListener('appinstalled', handleInstalled)
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  const handleInstallClick = async () => {
    if (!installPrompt) {
      setShowInstructions((current) => !current)
      return
    }

    const prompt = installPrompt
    setInstallPrompt(null)
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice.outcome === 'accepted') {
        setIsInstalled(true)
        setShowInstructions(false)
        return
      }
    } catch {
      // Fall back to browser instructions if the native prompt is unavailable.
    }
    setShowInstructions(true)
  }

  if (isInstalled !== false || isDismissed) return null

  const isIOS = typeof navigator !== 'undefined' && (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )

  return (
    <aside className="homepage-pwa-install-invite" aria-label="Pasang aplikasi RacePushbike">
      <button
        type="button"
        className="uiverse-pwa-install-button"
        onClick={() => void handleInstallClick()}
        aria-expanded={showInstructions}
        aria-controls="pwa-install-instructions"
      >
        <span>Install RacePushbike App</span>
      </button>
      <button
        type="button"
        className="homepage-pwa-install-dismiss"
        onClick={() => setIsDismissed(true)}
        aria-label="Tutup ajakan instal aplikasi"
      >
        ×
      </button>
      {showInstructions && (
        <div id="pwa-install-instructions" className="homepage-pwa-install-instructions" role="status">
          {isIOS ? (
            <ol>
              <li>Tekan tombol Bagikan di Safari.</li>
              <li>Pilih “Tambahkan ke Layar Utama”, lalu tekan “Tambah”.</li>
            </ol>
          ) : (
            <ol>
              <li>Buka menu browser (tanda ⋮ atau Bagikan).</li>
              <li>Pilih “Instal aplikasi” atau “Tambahkan ke layar utama”.</li>
            </ol>
          )}
          <button type="button" onClick={() => setShowInstructions(false)}>Oke</button>
        </div>
      )}
    </aside>
  )
}
