import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { TopNav } from './components/TopNav';
import { UnderwaterEngine } from './engine/UnderwaterEngine';
import { CameraViewId } from './engine/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<UnderwaterEngine | null>(null);

  const [activeView, setActiveView] = useState<CameraViewId>('overview');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [isDragging404, setIsDragging404] = useState(false);
  const [showReturnNotice, setShowReturnNotice] = useState(false);
  const [motionSupported, setMotionSupported] = useState(false);
  const [motionGranted, setMotionGranted] = useState(false);

  useEffect(() => {
    const hasDeviceMotion =
      typeof window !== 'undefined' &&
      'DeviceMotionEvent' in window &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    setMotionSupported(hasDeviceMotion);
  }, []);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new UnderwaterEngine(mountEl, {
      onContextLost: () => setContextLost(true),
      onContextRestored: () => setContextLost(false),
      onViewChange: (view) => setActiveView(view),
      onDragStateChange: (dragging) => setIsDragging404(dragging),
    });

    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        engine.resetScene();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectView = useCallback((view: CameraViewId) => {
    engineRef.current?.setCameraView(view);
  }, []);

  const handleExplore = useCallback(() => {
    const order: CameraViewId[] = ['overview', 'surface', 'seabed'];
    const nextIdx = (order.indexOf(activeView) + 1) % order.length;
    engineRef.current?.setCameraView(order[nextIdx]);
  }, [activeView]);

  const handleHome = useCallback(() => {
    engineRef.current?.resetScene();
    setShowReturnNotice(true);
    window.setTimeout(() => setShowReturnNotice(false), 3200);
  }, []);

  const handleStirWater = useCallback(() => {
    engineRef.current?.stirWater(1.75);
  }, []);

  const handleToggleSound = useCallback(() => {
    if (!engineRef.current) return;
    const enabled = engineRef.current.audio.toggle();
    setSoundEnabled(enabled);
  }, []);

  const handleRequestMotion = useCallback(async () => {
    if (!engineRef.current) return;
    const ok = await engineRef.current.requestMotionPermission();
    if (ok) setMotionGranted(true);
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.resetScene();
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#031926]">
      {/* Isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interactive underwater 404 aquarium environment"
      />

      {/* WebGL context-lost graceful fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#031926]/95 px-6 text-center">
          <div className="max-w-md space-y-3">
            <h1 className="font-display text-3xl font-semibold text-[#eaf7fa]">404 — This page sank.</h1>
            <p className="text-sm leading-relaxed text-[#a8d0db]">
              Graphics context was paused by your browser. Reload or restore the tab to resume the underwater scene.
            </p>
          </div>
        </div>
      )}

      {/* Minimal 3-Zone Top Navigation */}
      <TopNav onHome={handleHome} onExplore={handleExplore} activeView={activeView} />

      {/* Editorial 404 Message & Interaction Cue (non-blocking pointer-events-none) */}
      <section
        aria-label="Page status"
        className={`pointer-events-none fixed left-6 z-10 max-w-sm transition-opacity duration-200 sm:left-10 ${
          dockCollapsed ? 'bottom-16' : 'bottom-28 sm:bottom-24'
        } ${isDragging404 ? 'opacity-35' : 'opacity-100'}`}
      >
        <p className="mb-1.5 text-xs font-medium tracking-wide text-[#8bd7e5]">
          Error 404 <span aria-hidden="true">·</span> Submerged Basin
        </p>
        <h1
          className="font-display text-2xl font-semibold tracking-tight text-[#f0fbfd] sm:text-3xl"
          style={{ textWrap: 'balance', textShadow: '0 2px 14px rgba(2, 16, 26, 0.72)' }}
        >
          This page sank.
        </h1>
        <p
          className="mt-1.5 text-sm leading-relaxed text-[#c3e4ec]"
          style={{ textShadow: '0 1px 10px rgba(2, 16, 26, 0.78)' }}
        >
          Give the window a shake to stir the water, drag the numerals, or click anywhere to send ripples through the reef.
        </p>
      </section>

      {/* Subtle return-to-surface confirmation toast */}
      {showReturnNotice && (
        <div
          role="status"
          className="pointer-events-none fixed top-18 right-6 z-20 rounded-lg border border-[#8ce0ee]/25 bg-[#041b28]/90 px-3.5 py-2 text-xs text-[#dff5f9] sm:right-10"
        >
          Returned to reef overview and calm equilibrium.
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <ControlDock
        activeView={activeView}
        soundEnabled={soundEnabled}
        motionSupported={motionSupported}
        motionGranted={motionGranted}
        collapsed={dockCollapsed}
        onSelectView={handleSelectView}
        onStirWater={handleStirWater}
        onToggleSound={handleToggleSound}
        onRequestMotion={handleRequestMotion}
        onReset={handleReset}
        onToggleCollapse={() => setDockCollapsed((prev) => !prev)}
      />
    </main>
  );
}
