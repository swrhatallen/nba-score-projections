import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bundle, Game, MetricSet, Split, TeamStats, ViewMode } from "./types";
import { formatScore, parseMetricInput, projectScore } from "./projection";

const DATA_URL = "./data/nba_data.json";
const WORKFLOW_URL = "https://github.com/swrhatallen/nba-score-projections/actions/workflows/update-nba-data.yml";
const TEAM_NAMES: Record<string, string> = {
  ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets",
  CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GSW: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
  MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NOP: "New Orleans Pelicans",
  NYK: "New York Knicks", OKC: "Oklahoma City Thunder", ORL: "Orlando Magic",
  PHI: "Philadelphia 76ers", PHX: "Phoenix Suns", POR: "Portland Trail Blazers",
  SAC: "Sacramento Kings", SAS: "San Antonio Spurs", TOR: "Toronto Raptors",
  UTA: "Utah Jazz", WAS: "Washington Wizards",
};
const METRICS: { key: keyof MetricSet; label: string; short: string }[] = [
  { key: "oeff", label: "Hücum Verimliliği", short: "OEff" },
  { key: "deff", label: "Savunma Verimliliği", short: "DEff" },
  { key: "poss", label: "Maç Başına Pozisyon", short: "Poss" },
];
const STAT_KEYS: (keyof MetricSet)[] = ["oeff", "deff", "poss"];

type GameOverride = Record<string, Partial<Record<Split, Partial<MetricSet>>>>;
type Overrides = Record<string, GameOverride>;

function todayInIstanbul() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul", weekday: "short", month: "short", day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}

function tipTime(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

function statusLabel(status: Game["status"]) {
  return status === "live" ? "Canlı" : status === "final" ? "Bitti" : "Başlamadı";
}

function loadOverrides(): Overrides {
  try {
    return JSON.parse(localStorage.getItem("nba-game-overrides") || "{}") as Overrides;
  } catch {
    return {};
  }
}

function getMetrics(bundle: Bundle, game: Game, code: string | null, split: Split, overrides: Overrides): MetricSet | null {
  if (!code || !bundle.teams[code]) return null;
  const source = bundle.teams[code][split];
  const custom = overrides[game.id]?.[code]?.[split];
  return { ...source, ...custom };
}

function calculate(
  bundle: Bundle, game: Game, split: Split, overrides: Overrides, blendedPace: boolean,
) {
  const home = getMetrics(bundle, game, game.home.code, split, overrides);
  const away = getMetrics(bundle, game, game.away.code, split, overrides);
  if (!home || !away) return null;
  return { home, away, score: projectScore(home, away, blendedPace) };
}

function App() {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayInIstanbul);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Overrides>(loadOverrides);
  const [dark, setDark] = useState(localStorage.getItem("nba-theme") !== "light");
  const [mode, setMode] = useState<ViewMode>("2026");
  const [seasonWeight, setSeasonWeight] = useState(60);
  const [blendedPace, setBlendedPace] = useState(false);
  const [editing, setEditing] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");
  const [importMetric, setImportMetric] = useState<keyof MetricSet>("oeff");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Veri isteği başarısız oldu (${response.status}).`);
      const next = await response.json() as Bundle;
      if (!Array.isArray(next.games) || !next.teams) throw new Error("Veri paketi eksik veya hatalı.");
      setBundle(next);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "NBA veri paketi yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    localStorage.setItem("nba-game-overrides", JSON.stringify(overrides));
  }, [overrides]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("nba-theme", dark ? "dark" : "light");
  }, [dark]);

  const availableDates = useMemo(
    () => [...new Set(bundle?.games.map((game) => game.slate_date) || [])].sort(),
    [bundle],
  );
  const bundleWithBackup = useMemo(() => {
    if (!bundle || !overrides.__backup__) return bundle;
    const teams = { ...bundle.teams };
    for (const [code, splits] of Object.entries(overrides.__backup__)) {
      if (!teams[code]) continue;
      teams[code] = {
        ...teams[code],
        "2026": { ...teams[code]["2026"], ...splits["2026"] },
        last3: { ...teams[code].last3, ...splits.last3 },
      };
    }
    return { ...bundle, teams };
  }, [bundle, overrides]);
  const dayOffset = useMemo(() => {
    const diff = Math.round((new Date(`${selectedDate}T12:00:00Z`).getTime()
      - new Date(`${todayInIstanbul()}T12:00:00Z`).getTime()) / 86400000);
    return diff;
  }, [selectedDate]);
  const games = useMemo(
    () => (bundle?.games || []).filter((game) => game.slate_date === selectedDate)
      .sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [bundle, selectedDate],
  );
  const selectedGame = games.find((game) => game.id === selectedGameId)
    || bundle?.games.find((game) => game.id === selectedGameId) || null;

  function getProjection(game: Game, split: Split) {
    return bundleWithBackup ? calculate(bundleWithBackup, game, split, overrides, blendedPace) : null;
  }

  function blendedProjection(game: Game) {
    const season = getProjection(game, "2026");
    const last3 = getProjection(game, "last3");
    if (!season || !last3) return null;
    const seasonFraction = seasonWeight / 100;
    const recentFraction = 1 - seasonFraction;
    return {
      home: season.score.home * seasonFraction + last3.score.home * recentFraction,
      away: season.score.away * seasonFraction + last3.score.away * recentFraction,
      homeNormalized: season.score.homeNormalized || last3.score.homeNormalized,
      awayNormalized: season.score.awayNormalized || last3.score.awayNormalized,
    };
  }

  function displayedProjection(game: Game) {
    if (mode === "blend") return blendedProjection(game);
    return getProjection(game, mode)?.score || null;
  }

  function updateMetric(game: Game, code: string, split: Split, key: keyof MetricSet, raw: string) {
    const value = raw === "" ? undefined : parseMetricInput(raw);
    if (raw !== "" && value === null) return;
    setOverrides((current) => ({
      ...current,
      [game.id]: {
        ...current[game.id],
        [code]: {
          ...current[game.id]?.[code],
          [split]: { ...current[game.id]?.[code]?.[split], [key]: value },
        },
      },
    }));
  }

  function resetGameOverride(game: Game) {
    setOverrides((current) => {
      const next = { ...current };
      delete next[game.id];
      return next;
    });
  }

  function applyBackup(text: string) {
    setImportError("");
    try {
      const parsed = parseBackup(text, importMetric);
      setOverrides((current) => {
        const next = structuredClone(current);
        for (const [code, splits] of Object.entries(parsed)) {
          next["__backup__"] ||= {};
          next["__backup__"][code] ||= {};
          for (const split of ["2026", "last3"] as Split[]) {
            const values = splits[split];
            if (values) next["__backup__"][code][split] = { ...next["__backup__"][code][split], ...values };
          }
        }
        return next;
      });
      setImportOpen(false);
      setImportText("");
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Yedek veri ayrıştırılamadı.");
    }
  }

  if (!bundle && !loadError) {
    return <main className="loading-screen"><div className="brand-mark">B</div><p>NBA verileri yükleniyor…</p></main>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setSelectedGameId(null)} aria-label="Günlük maç programına dön">
          <span className="brand-mark">B</span><span>BASELINE<span className="brand-dot">.</span></span>
          <span className="brand-sub">NBA SKOR TAHMİNLERİ</span>
        </button>
        <div className="top-actions">
          <div className={`source-pill ${bundle?.source_status || "cached"}`}>
            <i />{bundle?.source_status === "live" ? "Canlı" : bundle?.source_status === "fallback_demo" ? "Örnek Veri" : "Önbellek"}
          </div>
          <button className="icon-button" onClick={() => setDark(!dark)} aria-label="Temayı değiştir" title="Temayı değiştir">
            {dark ? "☼" : "☾"}
          </button>
          <button className="refresh-button" onClick={() => void refresh()} disabled={loading}>
            <span className={loading ? "spin" : ""}>↻</span><span>{loading ? "Güncelleniyor" : "Verileri Yenile"}</span>
          </button>
        </div>
      </header>

      <main className="page-content">
        <section className="status-row">
          <div>
            <span className="eyebrow">VERİ DURUMU</span>
            <span className="updated-time">{bundle ? new Intl.DateTimeFormat("tr-TR", {
              timeZone: "Europe/Istanbul", dateStyle: "medium", timeStyle: "short",
            }).format(new Date(bundle.last_updated)) : "Kullanılamıyor"} TSİ</span>
          </div>
          <a className="workflow-link" href={WORKFLOW_URL} target="_blank" rel="noreferrer">Veri güncellemeyi çalıştır ↗</a>
        </section>

        {(bundle?.source_status === "cached" || bundle?.source_status === "fallback_demo" || loadError) && (
          <aside className={`notice ${bundle?.source_status === "fallback_demo" ? "demo-notice" : ""}`}>
            <span className="notice-icon">{bundle?.source_status === "fallback_demo" ? "◆" : "!"}</span>
            <div>
              <strong>{bundle?.source_status === "fallback_demo" ? "Örnek veri gösteriliyor — canlı veri değil" : "Son kullanılabilir önbellek verisi gösteriliyor"}</strong>
              <p>{loadError || Object.entries(bundle?.sources || {})
                .filter(([, source]) => source.message)
                .map(([name, source]) => `${name}: ${source.message}`).join(" · ")
                || "Son zamanlanmış veri güncellemesi tamamlanamadı."}</p>
            </div>
          </aside>
        )}

        {!selectedGame ? (
          <Schedule
            date={selectedDate}
            today={todayInIstanbul()}
            offset={dayOffset}
            availableDates={availableDates}
            games={games}
            bundle={bundleWithBackup || bundle}
            overrides={overrides}
            selectedMode={mode}
            seasonWeight={seasonWeight}
            onMode={setMode}
            onWeight={setSeasonWeight}
            onDate={setSelectedDate}
            onSelect={(game) => setSelectedGameId(game.id)}
            getProjection={getProjection}
            blendedProjection={blendedProjection}
            displayedProjection={displayedProjection}
          />
        ) : (
          <Detail
            game={selectedGame}
            bundle={bundleWithBackup || bundle!}
            overrides={overrides}
            mode={mode}
            seasonWeight={seasonWeight}
            blendedPace={blendedPace}
            editing={editing}
            onBack={() => { setSelectedGameId(null); setEditing(false); }}
            onMode={setMode}
            onWeight={setSeasonWeight}
            onPace={setBlendedPace}
            onEdit={setEditing}
            onMetric={updateMetric}
            onReset={() => resetGameOverride(selectedGame)}
            onImport={() => setImportOpen(true)}
            getProjection={getProjection}
            displayedProjection={displayedProjection}
          />
        )}
      </main>
      {importOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setImportOpen(false)}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="import-title" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setImportOpen(false)} aria-label="Kapat">×</button>
            <span className="eyebrow">YALNIZCA BU TARAYICIDA</span>
            <h2 id="import-title">Yedek Veri Yükle</h2>
            <p><code>team,split,oeff,deff,poss</code> sütunlarına sahip bir CSV yapıştırın veya TeamRankings'ten kopyaladığınız ham sekme ayrımlı tabloyu yapıştırın.</p>
            <label className="upload-button">
              CSV Yükle
              <input type="file" accept=".csv,text/csv" onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void file.text().then((text) => setImportText(text));
              }} />
            </label>
            <label className="import-metric">Ham tablo istatistiği
              <select value={importMetric} onChange={(event) => setImportMetric(event.target.value as keyof MetricSet)}>
                <option value="oeff">Hücum Verimliliği (OEff)</option>
                <option value="deff">Savunma Verimliliği (DEff)</option>
                <option value="poss">Maç Başına Pozisyon (Poss)</option>
              </select>
            </label>
            <textarea value={importText} onChange={(event) => setImportText(event.target.value)} placeholder={"team,split,oeff,deff,poss\nBOS,2026,1.14,1.07,99.2"} rows={9} />
            {importError && <p className="field-error">{importError}</p>}
            <button className="primary-button" onClick={() => applyBackup(importText)}>Bu tarayıcıya aktar</button>
          </section>
        </div>
      )}
      <footer>TAHMİNLER İSTATİSTİKSEL ÖNGÖRÜDÜR · TÜM SAATLER TÜRKİYE SAATİYLE (TSİ) GÖSTERİLİR</footer>
    </div>
  );
}

type AppProjection = { home: number; away: number; homeNormalized: boolean; awayNormalized: boolean };

type ScheduleProps = {
  date: string; today: string; offset: number; availableDates: string[]; games: Game[];
  bundle: Bundle | null; overrides: Overrides; selectedMode: ViewMode; seasonWeight: number;
  onMode: (mode: ViewMode) => void; onWeight: (weight: number) => void;
  onDate: (date: string) => void; onSelect: (game: Game) => void;
  getProjection: (game: Game, split: Split) => ReturnType<typeof calculate>;
  blendedProjection: (game: Game) => AppProjection | null;
  displayedProjection: (game: Game) => AppProjection | null;
};

function Schedule(props: ScheduleProps) {
  const { date, today, offset, availableDates, games, bundle, selectedMode, seasonWeight,
    onMode, onWeight, onDate, onSelect, displayedProjection } = props;
  const shortLabel = offset === -1 ? "Dün" : offset === 0 ? "Bugün" : offset === 1 ? "Yarın" : shortDate(date);
  return (
    <>
      <section className="hero">
        <div><span className="eyebrow">GÜNLÜK PROGRAM</span><h1>{offset === 0 ? "Bugünün maç programı" : offset === -1 ? "Dünün maç programı" : offset === 1 ? "Yarının maç programı" : `${shortLabel} maç programı`}</h1>
          <p>Her eşleşme. Tek ve şeffaf bir tahmin modeli.</p></div>
        <div className="board-date">{shortDate(date)}<span>TSİ · {date}</span></div>
      </section>
      <section className="date-controls">
        <div className="date-buttons">
          {[-1, 0, 1].map((delta) => {
            const target = new Date(`${today}T12:00:00Z`);
            target.setUTCDate(target.getUTCDate() + delta);
            const value = target.toISOString().slice(0, 10);
            return <button key={delta} className={date === value ? "date-button active" : "date-button"} onClick={() => onDate(value)}>
              {delta === -1 ? "Dün" : delta === 0 ? "Bugün" : "Yarın"}
            </button>;
          })}
        </div>
        <label className="date-picker">Tarihe git
          <select value={date} onChange={(event) => onDate(event.target.value)}>
            {[...new Set([...availableDates, date])].sort().map((value) =>
              <option key={value} value={value}>{shortDate(value)} · {value}</option>)}
          </select>
        </label>
      </section>
      <section className="board-toolbar">
        <div><strong>{games.length.toString().padStart(2, "0")}</strong><span> MAÇ</span></div>
        <div className="projection-switch">
          {(["2026", "last3", "blend"] as ViewMode[]).map((value) => <button key={value}
            className={selectedMode === value ? "selected" : ""} onClick={() => onMode(value)}>
            {value === "2026" ? "2026" : value === "last3" ? "Son 3 Maç" : "Karma"}
          </button>)}
        </div>
      </section>
      {selectedMode === "blend" && <div className="blend-control compact-blend">
        <span>2026 Sezon %{seasonWeight}</span><input type="range" min="0" max="100" value={seasonWeight}
          onChange={(event) => onWeight(Number(event.target.value))} /><span>Son 3 Maç %{100 - seasonWeight}</span>
      </div>}
      {games.length ? <section className="game-list">
        {games.map((game) => {
          const projection = displayedProjection(game);
          const home = game.home.code ? bundle?.teams[game.home.code] : null;
          const away = game.away.code ? bundle?.teams[game.away.code] : null;
          const mappingError = !home || !away || game.mapping_error?.length;
          const homeScore = projection?.home ?? 0;
          const awayScore = projection?.away ?? 0;
          const winner = homeScore >= awayScore ? "home" : "away";
          return <button className="game-card" key={game.id} onClick={() => onSelect(game)}>
            <div className="game-card-head">
              <span className={`game-status ${game.status}`}><i />{statusLabel(game.status)}</span>
              <span className="tip-time">{tipTime(game.start_time)} <small>TSİ · Maç Günü {game.slate_date}</small></span>
              <span className="card-arrow">↗</span>
            </div>
            {mappingError && <span className="mapping-error">Veri Eşleştirme Hatası · Eşleşmeyen takım adlarını kontrol edin</span>}
            <div className="matchup-row">
              <TeamLine side="away" team={game.away} stats={away} projection={awayScore} isWinner={winner === "away"} actual={game.score?.away} status={game.status} />
              <div className="vs-column"><span>@</span><i /></div>
              <TeamLine side="home" team={game.home} stats={home} projection={homeScore} isWinner={winner === "home"} actual={game.score?.home} status={game.status} />
            </div>
            <div className="card-foot">
              <span>{selectedMode === "2026" ? "2026 SEZON TAHMİNİ" : selectedMode === "last3" ? "SON 3 MAÇ TAHMİNİ" : "KARMA TAHMİN"}</span>
              {projection && <span className="card-total">TOPLAM <b>{formatScore(homeScore + awayScore)}</b><i /> FARK <b>{formatScore(Math.abs(homeScore - awayScore))}</b></span>}
            </div>
          </button>;
        })}
      </section> : <div className="empty-state"><span>◷</span><h2>Bu günde maç bulunamadı</h2><p>Başka bir tarih seçin veya bir sonraki veri güncellemesinden sonra tekrar kontrol edin.</p></div>}
      <div className="source-note"><span>TAHMİN MODELİ</span> Sezon verimliliği × takım temposu, rakip savunma ile ortalanarak hesaplanır. {bundle?.source_status === "fallback_demo" && <b>Arayüz önizlemesi için örnek veriler kullanılıyor.</b>}</div>
    </>
  );
}

function TeamLine({ side, team, stats, projection, isWinner, actual, status }: {
  side: "home" | "away"; team: Game["home"]; stats: TeamStats | null | undefined;
  projection: number; isWinner: boolean; actual: number | null | undefined; status: Game["status"];
}) {
  const code = team.code || "???";
  return <div className={`team-line ${side}`}>
    <div className={`team-monogram monogram-${code.slice(0, 1)}`}>{code.slice(0, 1)}</div>
    <div className="team-ident"><strong>{stats?.name || team.name}</strong><span>{code}</span></div>
    <div className={`score-block ${isWinner ? "projected-winner" : ""}`}>
      {status === "final" && typeof actual === "number" && <small className="actual-score">GERÇEK {actual}</small>}
      <strong>{formatScore(projection)}</strong><small>TAHMİN</small>
    </div>
  </div>;
}

type DetailProps = {
  game: Game; bundle: Bundle; overrides: Overrides; mode: ViewMode; seasonWeight: number;
  blendedPace: boolean; editing: boolean;
  onBack: () => void; onMode: (mode: ViewMode) => void; onWeight: (weight: number) => void;
  onPace: (pace: boolean) => void; onEdit: (editing: boolean) => void;
  onMetric: (game: Game, code: string, split: Split, key: keyof MetricSet, raw: string) => void;
  onReset: () => void; onImport: () => void;
  getProjection: (game: Game, split: Split) => ReturnType<typeof calculate>;
  displayedProjection: (game: Game) => AppProjection | null;
};

function Detail(props: DetailProps) {
  const { game, bundle, overrides, mode, seasonWeight, blendedPace, editing, onBack, onMode, onWeight, onPace, onEdit, onMetric, onReset, onImport, getProjection, displayedProjection } = props;
  const home = game.home.code ? bundle.teams[game.home.code] : null;
  const away = game.away.code ? bundle.teams[game.away.code] : null;
  const projection = displayedProjection(game);
  const teamStats = (code: string | null, split: Split) => {
    if (!code || !bundle.teams[code]) return null;
    return { ...bundle.teams[code][split], ...overrides[game.id]?.[code]?.[split] };
  };
  return (
    <>
      <button className="back-button" onClick={onBack}>← <span>Maç programına dön</span></button>
      <section className="detail-heading">
        <span className="eyebrow">{shortDate(game.slate_date)} · {tipTime(game.start_time)} TSİ</span>
        <h1>{away?.name || game.away.name} <i>@</i> {home?.name || game.home.name}</h1>
        <span className={`game-status ${game.status}`}><i />{statusLabel(game.status)}</span>
      </section>
      {(!home || !away) && <div className="mapping-error detail-mapping">Veri Eşleştirme Hatası · Bu eşleşme için istatistikler kullanılamıyor.</div>}

      <section className="detail-toolbar">
        <div className="projection-switch">
          {(["2026", "last3", "blend"] as ViewMode[]).map((value) => <button key={value}
            className={mode === value ? "selected" : ""} onClick={() => onMode(value)}>
            {value === "2026" ? "2026 Sezon Geneli" : value === "last3" ? "Son 3 Maç (Last 3)" : "Ağırlıklı Karma"}
          </button>)}
        </div>
        <div className="pace-control">
          <span>Tempo</span>
          <button className={blendedPace ? "toggle active" : "toggle"} onClick={() => onPace(!blendedPace)} aria-pressed={blendedPace}><i /></button>
          <b>{blendedPace ? "Ortak Maç Temposu" : "Her Takım Kendi Temposunda"}</b>
        </div>
        {mode === "blend" && <div className="blend-control"><span>2026 Sezon %{seasonWeight}</span>
          <input type="range" min="0" max="100" value={seasonWeight} onChange={(event) => onWeight(Number(event.target.value))} />
          <span>Son 3 Maç %{100 - seasonWeight}</span></div>}
      </section>

      <section className="scoreboard">
        <div className="scoreboard-top"><span className="eyebrow">TAHMİNİ SKORBORD</span><span>{mode === "blend" ? `KARMA · %${seasonWeight} / %${100 - seasonWeight}` : mode === "2026" ? "2026 SEZON GENELİ" : "SON 3 MAÇ (LAST 3)"}</span></div>
        <div className="score-columns">
          <ScoreTeam team={away} teamRef={game.away} score={projection?.away} winner={!!projection && projection.away > projection.home} />
          <div className="score-divider"><span>@</span><i /></div>
          <ScoreTeam team={home} teamRef={game.home} score={projection?.home} winner={!!projection && projection.home > projection.away} />
        </div>
        <div className="scoreboard-foot">
          <div><span>TAHMİNİ TOPLAM SAYI</span><strong>{projection ? formatScore(projection.home + projection.away) : "—"}</strong></div>
          <div><span>TAHMİNİ FARK</span><strong>{projection ? `${formatScore(Math.abs(projection.home - projection.away))} ${projection.home > projection.away ? "EV" : "DEP"}` : "—"}</strong></div>
          {game.status === "final" && typeof game.score?.home === "number" && typeof game.score.away === "number" && (
            <div><span>GERÇEK SKOR / HATA</span><strong>{game.score.away}–{game.score.home} · {projection ? `±${formatScore(Math.abs((game.score.home - game.score.away) - (projection.home - projection.away)))}` : ""}</strong></div>
          )}
        </div>
        {projection && (projection.homeNormalized || projection.awayNormalized) && <div className="normalization-note">↗ 100 hücumluk verimlilik değerleri otomatik olarak 1 hücum ölçeğine çevrildi.</div>}
      </section>
      <section className="split-comparison" aria-label="Sezon ve son 3 maç tahmin karşılaştırması">
        {(["2026", "last3"] as Split[]).map((split) => (
          <ProjectionComparison key={split} split={split} result={getProjection(game, split)}
            awayName={away?.name || game.away.name} homeName={home?.name || game.home.name} />
        ))}
      </section>

      <section className="data-section">
        <div className="section-heading"><div><span className="eyebrow">TEAMRANKINGS VERİLERİ</span><h2>Verimlilik ve tempo</h2></div>
          <div className="section-actions"><button className="text-button" onClick={onImport}>＋ Yedek Veri Yükle</button>
            <button className={editing ? "text-button active-text" : "text-button"} onClick={() => onEdit(!editing)}>{editing ? "Düzenlemeyi Bitir" : "✎ Verileri Manuel Düzenle"}</button></div>
        </div>
        {editing && <div className="editor-banner"><span>Değişiklikler yalnızca bu tarayıcıda saklanır.</span><button onClick={onReset}>Kaynak veriye sıfırla</button></div>}
        <div className="metrics-table-wrap">
          <table className="metrics-table">
            <thead><tr><th>İstatistik</th><th>{game.away.code || "Dep"} <small>DEP</small></th><th>{game.home.code || "Ev"} <small>EV</small></th></tr></thead>
            <tbody>{METRICS.map((metric) => <MetricRows key={metric.key} metric={metric} game={game} editing={editing}
              awayCode={game.away.code} homeCode={game.home.code} away={away} home={home}
              teamStats={teamStats} onMetric={onMetric} />)}</tbody>
          </table>
        </div>
      </section>

      <section className="data-section breakdown-section">
        <div className="section-heading"><div><span className="eyebrow">ŞEFFAF HESAP</span><h2>Hesaplama adımları</h2></div>
          <span className="breakdown-tag">{blendedPace ? "ORTAK MAÇ TEMPOSU" : "HER TAKIM KENDİ TEMPOSUNDA"}</span></div>
        {(["2026", "last3"] as Split[]).map((split) => {
          const result = getProjection(game, split);
          const hs = teamStats(game.home.code, split);
          const as = teamStats(game.away.code, split);
          if (!result || !hs || !as) return <p className="empty-detail" key={split}>Bu hesaplama için takım verileri kullanılamıyor.</p>;
          return <div className="split-breakdown" key={split}>
            <h3>{split === "2026" ? "2026 Sezon Geneli" : "Son 3 Maç (Last 3)"}</h3>
            <FormulaLine name={game.home.name} ownOeff={hs.oeff} opponentDeff={as.deff} pace={blendedPace ? (hs.poss + as.poss) / 2 : hs.poss} score={result.score.home} />
            <FormulaLine name={game.away.name} ownOeff={as.oeff} opponentDeff={hs.deff} pace={blendedPace ? (hs.poss + as.poss) / 2 : as.poss} score={result.score.away} />
          </div>;
        })}
      </section>
    </>
  );
}

function ScoreTeam({ team, teamRef, score, winner }: {
  team: TeamStats | null; teamRef: Game["home"]; score?: number; winner: boolean;
}) {
  const code = teamRef.code || "???";
  return <div className="score-team">
    <div className={`team-monogram large monogram-${code.slice(0, 1)}`}>{code.slice(0, 1)}</div>
    <span className="score-team-code">{code}</span>
    <span className="score-team-name">{team?.name || teamRef.name}</span>
    <strong className={winner ? "score-winner" : ""}>{score === undefined ? "—" : formatScore(score)}</strong>
    <small>{winner ? "TAHMİNİ KAZANAN" : "TAHMİNİ SKOR"}</small>
    {score !== undefined && <small className="rounded-recommendation">YUVARLANMIŞ · {Math.round(score)} SAYI</small>}
  </div>;
}

function ProjectionComparison({ split, result, awayName, homeName }: {
  split: Split; result: ReturnType<typeof calculate>; awayName: string; homeName: string;
}) {
  const homeScore = result?.score.home;
  const awayScore = result?.score.away;
  return <div className="comparison-card">
    <span>{split === "2026" ? "2026 SEZON GENELİ" : "SON 3 MAÇ (LAST 3)"}</span>
    <div className="comparison-score-row"><label>{awayName}</label><strong>{awayScore === undefined ? "—" : formatScore(awayScore)}</strong></div>
    <div className="comparison-score-row"><label>{homeName}</label><strong>{homeScore === undefined ? "—" : formatScore(homeScore)}</strong></div>
    <div className="comparison-totals">
      <span>TOPLAM <b>{result ? formatScore(result.score.home + result.score.away) : "—"}</b></span>
      <span>FARK <b>{result ? formatScore(Math.abs(result.score.home - result.score.away)) : "—"}</b></span>
    </div>
  </div>;
}

function MetricRows({ metric, game, editing, awayCode, homeCode, away, home, teamStats, onMetric }: {
  metric: (typeof METRICS)[number]; game: Game; editing: boolean; awayCode: string | null; homeCode: string | null;
  away: TeamStats | null; home: TeamStats | null;
  teamStats: (code: string | null, split: Split) => MetricSet | null;
  onMetric: DetailProps["onMetric"];
}) {
  return <>{(["2026", "last3"] as Split[]).map((split) => <tr key={`${metric.key}-${split}`}>
    {split === "2026" && <td className="metric-name" rowSpan={2}>{metric.label} <span>({metric.short})</span></td>}
    <td className="metric-cell">{editing && awayCode && away ? <MetricInput teamName={away.name} metric={metric} split={split}
      value={teamStats(awayCode, split)?.[metric.key] ?? ""} game={game} code={awayCode} onMetric={onMetric} />
      : <><b>{formatMetric(teamStats(awayCode, split)?.[metric.key])}</b><small>{split === "2026" ? "2026" : "SON 3"}</small></>}</td>
    <td className="metric-cell">{editing && homeCode && home ? <MetricInput teamName={home.name} metric={metric} split={split}
      value={teamStats(homeCode, split)?.[metric.key] ?? ""} game={game} code={homeCode} onMetric={onMetric} />
      : <><b>{formatMetric(teamStats(homeCode, split)?.[metric.key])}</b><small>{split === "2026" ? "2026" : "SON 3"}</small></>}</td>
  </tr>)}</>;
}

function formatMetric(value: number | undefined) {
  return typeof value === "number" ? new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 }).format(value) : "—";
}

function MetricInput({ teamName, metric, split, value, game, code, onMetric }: {
  teamName: string; metric: (typeof METRICS)[number]; split: Split; value: number | string;
  game: Game; code: string; onMetric: DetailProps["onMetric"];
}) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState("");
  useEffect(() => { setDraft(String(value)); }, [value]);
  function save(raw: string) {
    const parsed = parseMetricInput(raw);
    if (!parsed) { setError("Pozitif bir sayı girin (virgül veya nokta kullanabilirsiniz)."); return; }
    setError("");
    onMetric(game, code, split, metric.key, raw);
  }
  return <label className="metric-input-label"><span>{split === "2026" ? "2026" : "SON 3"} · {teamName}</span>
    <input inputMode="decimal" aria-label={`${teamName} ${metric.label} ${split === "2026" ? "2026" : "Son 3 Maç"}`} value={draft}
      onChange={(event) => setDraft(event.target.value)} onBlur={() => save(draft)}
      onKeyDown={(event) => { if (event.key === "Enter") save(draft); }} />
    {error && <small className="field-error">{error}</small>}
  </label>;
}

function FormulaLine({ name, ownOeff, opponentDeff, pace, score }: {
  name: string; ownOeff: number; opponentDeff: number; pace: number; score: number;
}) {
  const own = ownOeff > 10 ? ownOeff / 100 : ownOeff;
  const defense = opponentDeff > 10 ? opponentDeff / 100 : opponentDeff;
  return <div className="formula-line">
    <strong>{name}</strong>
    <code>(({formatMetric(own)} × {formatMetric(pace)}) + ({formatMetric(defense)} × {formatMetric(pace)})) / 2</code>
    <span>= ({formatScore(own * pace)} + {formatScore(defense * pace)}) / 2 = <b>{formatScore(score)}</b></span>
  </div>;
}

function parseBackup(text: string, selectedMetric: keyof MetricSet): Record<string, Partial<Record<Split, Partial<MetricSet>>>> {
  const lines = text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Önce yedek veriyi yapıştırın veya bir CSV dosyası seçin.");
  const result: Record<string, Partial<Record<Split, Partial<MetricSet>>>> = {};
  const header = lines[0].toLowerCase().split(/[,\t;]/).map((item) => item.trim());
  if (header.includes("team") && header.includes("split")) {
    const indexes = Object.fromEntries(header.map((value, index) => [value, index]));
    for (const line of lines.slice(1)) {
      const values = line.split(/[,\t;]/).map((item) => item.trim());
      const code = resolveTeam(values[indexes.team] || "");
      const splitValue = (values[indexes.split] || "").toLowerCase();
      const split: Split | null = splitValue === "2026" || splitValue === "season" ? "2026" : splitValue === "last3" || splitValue === "last 3" ? "last3" : null;
      if (!code || !split) continue;
      const metrics: Partial<MetricSet> = {};
      for (const key of STAT_KEYS) {
        const index = indexes[key];
        if (index !== undefined && values[index]) {
          const parsed = parseMetricInput(values[index]);
          if (!parsed) throw new Error(`${values[indexes.team]} için geçersiz ${key} değeri.`);
          metrics[key] = parsed;
        }
      }
      if (Object.keys(metrics).length) (result[code] ||= {})[split] = { ...result[code]?.[split], ...metrics };
    }
  } else {
    let metric: keyof MetricSet | null = selectedMetric;
    let teamIndex = 0;
    let seasonIndex = 1;
    let last3Index = 2;
    for (const line of lines) {
      const lower = line.toLowerCase();
      if (lower.includes("offensive efficiency") || lower === "oeff") { metric = "oeff"; continue; }
      if (lower.includes("defensive efficiency") || lower === "deff") { metric = "deff"; continue; }
      if (lower.includes("possessions") || lower === "poss") { metric = "poss"; continue; }
      const columns = line.split(/\t|,|;/).map((item) => item.trim());
      const lowerColumns = columns.map((item) => item.toLowerCase());
      const headerTeamIndex = lowerColumns.findIndex((item) => item === "team");
      if (headerTeamIndex !== -1) {
        teamIndex = headerTeamIndex;
        seasonIndex = lowerColumns.findIndex((item) => item === "2026" || item.includes("season"));
        last3Index = lowerColumns.findIndex((item) => item.includes("last 3") || item.includes("last three"));
        if (seasonIndex === -1) seasonIndex = teamIndex + 1;
        if (last3Index === -1) last3Index = seasonIndex + 1;
        continue;
      }
      if (!metric || columns.length <= Math.max(teamIndex, seasonIndex, last3Index)) continue;
      const code = resolveTeam(columns[teamIndex] || "");
      if (!code) continue;
      const season = parseMetricInput(columns[seasonIndex]);
      const last3 = parseMetricInput(columns[last3Index] || "");
      if (!season || !last3) throw new Error(`${columns[teamIndex]} için geçersiz TeamRankings değerleri.`);
      (result[code] ||= {})["2026"] = { ...result[code]?.["2026"], [metric]: season };
      (result[code] ||= {}).last3 = { ...result[code]?.last3, [metric]: last3 };
    }
  }
  if (!Object.keys(result).length) throw new Error("Tanınan bir NBA takımı satırı bulunamadı. Takım adlarını ve başlıkları kontrol edin.");
  return result;
}

function resolveTeam(input: string): string | null {
  const normalized = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  const alias = Object.entries(TEAM_NAMES).find(([code, name]) =>
    code.toLowerCase() === normalized || name.toLowerCase().replace(/[^a-z0-9]/g, "") === normalized);
  return alias?.[0] || null;
}

export default App;
