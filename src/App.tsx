import { useEffect, useState, useSyncExternalStore } from "react";
import { GameScreen } from "./components/GameScreen";
import { StartMenu } from "./components/StartMenu";
import hexPonyLogo from "./assets/hexpony.svg";
import { sfx } from "./game/audio";
import type { Difficulty } from "./game/config";
import { randomSeedLabel } from "./game/seed";
import { hydrateSaveFromDb, loadSave, subscribeSave } from "./game/storage";

interface Session {
  id: number;
  difficulty: Difficulty;
  seed: string;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const save = useSyncExternalStore(subscribeSave, loadSave);

  useEffect(() => {
    void hydrateSaveFromDb();
    const timer = window.setTimeout(() => setShowSplash(false), 1400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = save.reduceMotion ? "true" : "false";
  }, [save.reduceMotion]);

  useEffect(() => {
    sfx.muted = save.muted;
    sfx.setMusicVolume(save.musicVolume);
    sfx.setSfxVolume(save.sfxVolume);
  }, [save.muted, save.musicVolume, save.sfxVolume]);

  useEffect(() => {
    sfx.setMusicMode(session ? "playing" : "menu");
    if (!session) sfx.setTension(0);
  }, [session]);

  if (showSplash) {
    return (
      <main className="grid h-dvh place-items-center bg-[#0f141a] p-8">
        <img src={hexPonyLogo} alt="HexPony" width={108} height={35} className="h-auto w-full max-w-xs" />
      </main>
    );
  }

  if (!session) {
    return (
      <StartMenu
        onPlay={(difficulty, seed) => setSession({ id: Date.now(), difficulty, seed })}
      />
    );
  }

  return (
    <GameScreen
      key={session.id}
      difficulty={session.difficulty}
      seedLabel={session.seed}
      onNewRound={() => setSession({ ...session, id: Date.now(), seed: randomSeedLabel() })}
      onRetrySeed={() => setSession({ ...session, id: Date.now() })}
      onMenu={() => setSession(null)}
    />
  );
}
