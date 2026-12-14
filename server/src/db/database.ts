import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  BracketFormat,
  CoachingNote,
  GameTitle,
  LadderEntry,
  Player,
  PlayerRating,
  PlayerRole,
  RubricScores,
  ScrimLog,
  ScrimSummary,
  Tournament,
  TournamentTeam,
  TryoutPublicView,
  TryoutReviewRow,
  TryoutSubmissionRow,
  VetoFormat,
  VetoRoom,
} from '../types.js';
import {
  classifyMeritTier,
  DEFAULT_RATING,
  DEFAULT_RD,
  DEFAULT_VOLATILITY,
  predictTeamWinProbability,
  updateGlicko2Rating,
} from '../services/glicko2.js';
import {
  computeWeightedMeritScore,
  REQUIRED_BLIND_REVIEWS,
  sanitizeTryoutForView,
} from '../services/tryoutService.js';
import { applyVetoAction, createVetoRoom, GAME_MAP_POOLS } from '../services/vetoEngine.js';
import { createTournamentBracket, reportBracketMatchScore } from '../services/bracketEngine.js';

export interface PugHistoryRecord {
  id: string;
  game: GameTitle;
  mapName: string;
  teamA: Array<{ playerId: string; handle: string; ratingBefore: number; ratingDelta: number }>;
  teamB: Array<{ playerId: string; handle: string; ratingBefore: number; ratingDelta: number }>;
  winner: 'A' | 'B';
  winProbA: number;
  ratingDeltaPreMatch: number;
  createdAt: string;
}

export class MeritDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedIfEmpty();
    this.seedScrimsIfEmpty();
  }

  public close(): void {
    this.db.close();
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error if transaction is already closed
      }
      throw err;
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        city TEXT NOT NULL,
        region_tag TEXT NOT NULL,
        primary_role TEXT NOT NULL,
        secondary_role TEXT NOT NULL,
        hero_pool_json TEXT NOT NULL,
        is_nri INTEGER NOT NULL DEFAULT 0,
        past_orgs TEXT NOT NULL DEFAULT 'Independent',
        discord_tag TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS player_ratings (
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        game TEXT NOT NULL,
        rating REAL NOT NULL,
        rd REAL NOT NULL,
        volatility REAL NOT NULL,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        streak INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(player_id, game)
      );

      CREATE TABLE IF NOT EXISTS tryouts (
        id TEXT PRIMARY KEY,
        candidate_code TEXT NOT NULL UNIQUE,
        player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
        player_handle TEXT NOT NULL,
        city TEXT NOT NULL,
        region_tag TEXT NOT NULL,
        is_nri INTEGER NOT NULL DEFAULT 0,
        past_orgs TEXT NOT NULL DEFAULT 'Independent',
        discord_tag TEXT NOT NULL DEFAULT '',
        game TEXT NOT NULL,
        role TEXT NOT NULL,
        hero_pool_json TEXT NOT NULL,
        vod_url TEXT NOT NULL,
        vod_title TEXT NOT NULL,
        duration_sec INTEGER NOT NULL DEFAULT 600,
        submitted_at TEXT NOT NULL,
        revealed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS tryout_reviews (
        id TEXT PRIMARY KEY,
        tryout_id TEXT NOT NULL REFERENCES tryouts(id) ON DELETE CASCADE,
        reviewer_alias TEXT NOT NULL COLLATE NOCASE,
        mechanics REAL NOT NULL,
        positioning REAL NOT NULL,
        comms_timing REAL NOT NULL,
        ult_economy REAL NOT NULL,
        adaptability REAL NOT NULL,
        weighted_score REAL NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(tryout_id, reviewer_alias)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_tryout_reviews_unique_reviewer
        ON tryout_reviews(tryout_id, LOWER(reviewer_alias));

      CREATE TABLE IF NOT EXISTS pug_matches (
        id TEXT PRIMARY KEY,
        game TEXT NOT NULL,
        map_name TEXT NOT NULL,
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        winner TEXT NOT NULL,
        win_prob_a REAL NOT NULL,
        rating_delta_pre REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tournaments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        game TEXT NOT NULL,
        format TEXT NOT NULL,
        status TEXT NOT NULL,
        champion_team_id TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS veto_rooms (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game TEXT NOT NULL,
        format TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS coaching_notes (
        id TEXT PRIMARY KEY,
        tryout_id TEXT REFERENCES tryouts(id) ON DELETE SET NULL,
        candidate_code TEXT,
        game TEXT NOT NULL,
        map_name TEXT NOT NULL,
        timestamp_sec INTEGER NOT NULL,
        category TEXT NOT NULL,
        author TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scrim_logs (
        id TEXT PRIMARY KEY,
        game TEXT NOT NULL CHECK (game IN ('OW2', 'Valorant', 'Marvel Rivals')),
        opponent TEXT NOT NULL CHECK (length(trim(opponent)) >= 2),
        map_name TEXT NOT NULL CHECK (length(trim(map_name)) >= 2),
        score_us INTEGER NOT NULL CHECK (score_us >= 0 AND score_us <= 30),
        score_them INTEGER NOT NULL CHECK (score_them >= 0 AND score_them <= 30),
        result TEXT NOT NULL CHECK (
          result IN ('WIN', 'LOSS', 'DRAW') AND
          (
            (result = 'WIN' AND score_us > score_them) OR
            (result = 'LOSS' AND score_us < score_them) OR
            (result = 'DRAW' AND score_us = score_them)
          )
        ),
        mvp TEXT NOT NULL CHECK (length(trim(mvp)) >= 2),
        key_mistake TEXT NOT NULL CHECK (length(trim(key_mistake)) >= 3),
        next_scrim_drill TEXT NOT NULL CHECK (length(trim(next_scrim_drill)) >= 3),
        coach_author TEXT NOT NULL CHECK (length(trim(coach_author)) >= 2),
        created_at TEXT NOT NULL,
        CHECK (score_us + score_them > 0),
        CHECK (NOT (score_us = 30 AND score_them = 30))
      );

      CREATE INDEX IF NOT EXISTS idx_scrim_logs_game_created
        ON scrim_logs(game, created_at DESC);
    `);
  }

  private seedIfEmpty(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM players').get() as { c: number };
    if (countRow.c > 0) return;

    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();

    const seedPlayers: Array<{
      id: string;
      handle: string;
      city: string;
      regionTag: string;
      primaryRole: PlayerRole;
      secondaryRole: PlayerRole;
      heroPool: string[];
      isNri: number;
      pastOrgs: string;
      discordTag: string;
      ratings: Record<GameTitle, [number, number, number, number, number]>; // rating, rd, wins, losses, streak
    }> = [
      {
        id: 'plr-01',
        handle: 'KaveriBall',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Tank',
        secondaryRole: 'Flex',
        heroPool: ['Wrecking Ball', 'Winston', 'D.Va', 'Venom'],
        isNri: 0,
        pastOrgs: 'Chennai Scrim Collective',
        discordTag: 'kaveriball#044',
        ratings: { OW2: [1912, 54, 28, 7, 5], Valorant: [1640, 92, 12, 8, 2], 'Marvel Rivals': [1835, 68, 19, 6, 3] },
      },
      {
        id: 'plr-02',
        handle: 'FilterKaapiAna',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Support',
        secondaryRole: 'Flex',
        heroPool: ['Ana', 'Kiriko', 'Zenyatta', 'Luna Snow'],
        isNri: 0,
        pastOrgs: 'Mylapore Five',
        discordTag: 'kaapiana#4401',
        ratings: { OW2: [1868, 58, 24, 9, 4], Valorant: [1685, 84, 15, 9, 1], 'Marvel Rivals': [1790, 74, 16, 7, 2] },
      },
      {
        id: 'plr-03',
        handle: 'NammaJett',
        city: 'Bengaluru',
        regionTag: 'IND-SOUTH',
        primaryRole: 'DPS',
        secondaryRole: 'Flex',
        heroPool: ['Jett', 'Tracer', 'Raze', 'Spider-Man'],
        isNri: 0,
        pastOrgs: 'Koramangala LAN Club',
        discordTag: 'nammajett#8080',
        ratings: { OW2: [1844, 62, 22, 10, 3], Valorant: [1940, 49, 31, 6, 6], 'Marvel Rivals': [1810, 72, 17, 7, 2] },
      },
      {
        id: 'plr-04',
        handle: 'VadaPavTracer',
        city: 'Mumbai',
        regionTag: 'IND-WEST',
        primaryRole: 'DPS',
        secondaryRole: 'DPS',
        heroPool: ['Tracer', 'Sojourn', 'Neon', 'Psylocke'],
        isNri: 0,
        pastOrgs: 'Dadar Pulse',
        discordTag: 'vadapav#2201',
        ratings: { OW2: [1882, 56, 26, 8, 2], Valorant: [1805, 66, 20, 9, -1], 'Marvel Rivals': [1862, 64, 21, 5, 4] },
      },
      {
        id: 'plr-05',
        handle: 'DilliDash',
        city: 'New Delhi',
        regionTag: 'IND-NORTH',
        primaryRole: 'DPS',
        secondaryRole: 'Flex',
        heroPool: ['Genji', 'Echo', 'Reyna', 'Star-Lord'],
        isNri: 0,
        pastOrgs: 'NCR Vanguard',
        discordTag: 'dillidash#1100',
        ratings: { OW2: [1765, 68, 19, 11, 2], Valorant: [1855, 60, 23, 8, 3], 'Marvel Rivals': [1748, 78, 14, 9, 1] },
      },
      {
        id: 'plr-06',
        handle: 'BandraSmoke',
        city: 'Mumbai',
        regionTag: 'IND-WEST',
        primaryRole: 'Support',
        secondaryRole: 'Tank',
        heroPool: ['Omen', 'Brimstone', 'Lucio', 'Cloak & Dagger'],
        isNri: 0,
        pastOrgs: 'WestCoast Mix',
        discordTag: 'bandrasmoke#992',
        ratings: { OW2: [1730, 71, 17, 11, 1], Valorant: [1876, 55, 25, 7, 4], 'Marvel Rivals': [1710, 82, 13, 8, -1] },
      },
      {
        id: 'plr-07',
        handle: 'CyberabadFlex',
        city: 'Hyderabad',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Flex',
        secondaryRole: 'Tank',
        heroPool: ['Sigma', 'Sova', 'Baptiste', 'Magneto'],
        isNri: 0,
        pastOrgs: 'Deccan Knights',
        discordTag: 'cyberflex#404',
        ratings: { OW2: [1794, 65, 20, 10, 2], Valorant: [1772, 69, 18, 10, 1], 'Marvel Rivals': [1888, 57, 24, 6, 5] },
      },
      {
        id: 'plr-08',
        handle: 'MarinaMercy',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Support',
        secondaryRole: 'Support',
        heroPool: ['Brigitte', 'Kiriko', 'Sage', 'Mantis'],
        isNri: 0,
        pastOrgs: 'Independent',
        discordTag: 'marinasup#044',
        ratings: { OW2: [1748, 69, 18, 11, 3], Valorant: [1625, 95, 11, 9, 1], 'Marvel Rivals': [1782, 70, 17, 8, 2] },
      },
      {
        id: 'plr-09',
        handle: 'IndiranagarOmen',
        city: 'Bengaluru',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Tank',
        secondaryRole: 'Support',
        heroPool: ['Omen', 'Ramattra', 'Viper', 'Doctor Strange'],
        isNri: 0,
        pastOrgs: 'BLR Nocturne',
        discordTag: 'indiomen#560',
        ratings: { OW2: [1712, 72, 16, 12, -1], Valorant: [1890, 52, 27, 7, 5], 'Marvel Rivals': [1795, 69, 18, 8, 2] },
      },
      {
        id: 'plr-10',
        handle: 'DeccanRein',
        city: 'Hyderabad',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Tank',
        secondaryRole: 'Tank',
        heroPool: ['Reinhardt', 'Junker Queen', 'Breach', 'Hulk'],
        isNri: 0,
        pastOrgs: 'Charminar Crush',
        discordTag: 'deccanrein#771',
        ratings: { OW2: [1815, 61, 21, 9, 2], Valorant: [1590, 98, 10, 10, -1], 'Marvel Rivals': [1824, 66, 19, 7, 3] },
      },
      {
        id: 'plr-11',
        handle: 'PuneWidow',
        city: 'Pune',
        regionTag: 'IND-WEST',
        primaryRole: 'DPS',
        secondaryRole: 'DPS',
        heroPool: ['Widowmaker', 'Ashe', 'Chamber', 'Hela'],
        isNri: 0,
        pastOrgs: 'Shivajinagar AimLab',
        discordTag: 'punewidow#201',
        ratings: { OW2: [1780, 67, 19, 11, 1], Valorant: [1740, 72, 17, 10, 2], 'Marvel Rivals': [1840, 63, 20, 7, 3] },
      },
      {
        id: 'plr-12',
        handle: 'KochiKiri',
        city: 'Kochi',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Support',
        secondaryRole: 'Flex',
        heroPool: ['Kiriko', 'Illari', 'Skye', 'Invisible Woman'],
        isNri: 0,
        pastOrgs: 'Malabar Esports',
        discordTag: 'kochikiri#682',
        ratings: { OW2: [1832, 60, 23, 9, 4], Valorant: [1715, 76, 15, 10, 1], 'Marvel Rivals': [1768, 74, 16, 8, 1] },
      },
      {
        id: 'plr-13',
        handle: 'HowrahSova',
        city: 'Kolkata',
        regionTag: 'IND-EAST',
        primaryRole: 'Flex',
        secondaryRole: 'Support',
        heroPool: ['Sova', 'Fade', 'Zenyatta', 'Adam Warlock'],
        isNri: 0,
        pastOrgs: 'Bengal Lineups',
        discordTag: 'howrahsova#330',
        ratings: { OW2: [1655, 78, 14, 12, -1], Valorant: [1830, 61, 22, 9, 2], 'Marvel Rivals': [1690, 84, 12, 9, 1] },
      },
      {
        id: 'plr-14',
        handle: 'TeynampetZarya',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Tank',
        secondaryRole: 'Flex',
        heroPool: ['Zarya', 'Sigma', 'Cypher', 'Groot'],
        isNri: 0,
        pastOrgs: 'Independent',
        discordTag: 'teynampet#448',
        ratings: { OW2: [1692, 74, 15, 11, 1], Valorant: [1670, 81, 14, 10, 2], 'Marvel Rivals': [1755, 73, 16, 8, 2] },
      },
      {
        id: 'plr-15',
        handle: 'GurgaonGrind',
        city: 'Gurugram',
        regionTag: 'IND-NORTH',
        primaryRole: 'DPS',
        secondaryRole: 'Flex',
        heroPool: ['Cassidy', 'Soldier: 76', 'Iso', 'Punisher'],
        isNri: 0,
        pastOrgs: 'CyberHub 5',
        discordTag: 'ggngrind#122',
        ratings: { OW2: [1678, 76, 15, 12, -2], Valorant: [1755, 71, 17, 9, 1], 'Marvel Rivals': [1725, 79, 14, 9, -1] },
      },
      {
        id: 'plr-16',
        handle: 'JayanagarLucio',
        city: 'Bengaluru',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Support',
        secondaryRole: 'Support',
        heroPool: ['Lucio', 'Juno', 'Killjoy', 'Rocket Raccoon'],
        isNri: 0,
        pastOrgs: 'BLR SpeedBoost',
        discordTag: 'jayalucio#561',
        ratings: { OW2: [1798, 63, 20, 9, 3], Valorant: [1695, 79, 14, 10, 1], 'Marvel Rivals': [1775, 71, 16, 8, 2] },
      },
      {
        id: 'plr-17',
        handle: 'BayAreaResume',
        city: 'San Jose (NRI)',
        regionTag: 'NRI-NA',
        primaryRole: 'DPS',
        secondaryRole: 'Flex',
        heroPool: ['Genji', 'Tracer', 'Jett', 'Black Panther'],
        isNri: 1,
        pastOrgs: 'Ex-NA Collegiate T3 Sub',
        discordTag: 'bayresume#990',
        ratings: { OW2: [1620, 96, 9, 9, -2], Valorant: [1645, 92, 10, 9, -1], 'Marvel Rivals': [1615, 99, 8, 9, -1] },
      },
      {
        id: 'plr-18',
        handle: 'AdyarDoom',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        primaryRole: 'Tank',
        secondaryRole: 'DPS',
        heroPool: ['Doomfist', 'Wrecking Ball', 'Yoru', 'Captain America'],
        isNri: 0,
        pastOrgs: 'Independent',
        discordTag: 'adyardoom#044',
        ratings: { OW2: [1754, 68, 18, 10, 2], Valorant: [1610, 95, 10, 10, 1], 'Marvel Rivals': [1738, 76, 15, 8, 1] },
      },
      {
        id: 'plr-19',
        handle: 'ColabaBap',
        city: 'Mumbai',
        regionTag: 'IND-WEST',
        primaryRole: 'Support',
        secondaryRole: 'DPS',
        heroPool: ['Baptiste', 'Ana', 'Astra', 'Jeff the Land Shark'],
        isNri: 0,
        pastOrgs: 'South Mumbai Five',
        discordTag: 'colababap#229',
        ratings: { OW2: [1660, 77, 14, 11, 1], Valorant: [1788, 66, 19, 9, 2], 'Marvel Rivals': [1685, 84, 13, 9, 1] },
      },
      {
        id: 'plr-20',
        handle: 'HitechSpidey',
        city: 'Hyderabad',
        regionTag: 'IND-SOUTH',
        primaryRole: 'DPS',
        secondaryRole: 'Flex',
        heroPool: ['Spider-Man', 'Tracer', 'Raze', 'Magik'],
        isNri: 0,
        pastOrgs: 'Gachibowli Grinders',
        discordTag: 'hitechspidey#500',
        ratings: { OW2: [1718, 73, 16, 11, 1], Valorant: [1730, 74, 16, 10, 1], 'Marvel Rivals': [1905, 55, 25, 5, 6] },
      },
    ];

    const insertPlayer = this.db.prepare(`
      INSERT INTO players (id, handle, city, region_tag, primary_role, secondary_role, hero_pool_json, is_nri, past_orgs, discord_tag, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertRating = this.db.prepare(`
      INSERT INTO player_ratings (id, player_id, game, rating, rd, volatility, wins, losses, streak, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of seedPlayers) {
      insertPlayer.run(
        p.id,
        p.handle,
        p.city,
        p.regionTag,
        p.primaryRole,
        p.secondaryRole,
        JSON.stringify(p.heroPool),
        p.isNri,
        p.pastOrgs,
        p.discordTag,
        hoursAgo(240)
      );
      for (const game of ['OW2', 'Valorant', 'Marvel Rivals'] as GameTitle[]) {
        const [rating, rd, wins, losses, streak] = p.ratings[game];
        insertRating.run(
          `${p.id}-${game}`,
          p.id,
          game,
          rating,
          rd,
          DEFAULT_VOLATILITY,
          wins,
          losses,
          streak,
          hoursAgo(4)
        );
      }
    }

    // Seed Blind Tryouts (including 2/3 reviews ready for instant 3rd-review reveal!)
    const insertTryout = this.db.prepare(`
      INSERT INTO tryouts (id, candidate_code, player_id, player_handle, city, region_tag, is_nri, past_orgs, discord_tag, game, role, hero_pool_json, vod_url, vod_title, duration_sec, submitted_at, revealed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertReview = this.db.prepare(`
      INSERT INTO tryout_reviews (id, tryout_id, reviewer_alias, mechanics, positioning, comms_timing, ult_economy, adaptability, weighted_score, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedTryouts: Array<{
      id: string;
      code: string;
      playerId: string | null;
      handle: string;
      city: string;
      regionTag: string;
      isNri: number;
      pastOrgs: string;
      discordTag: string;
      game: GameTitle;
      role: PlayerRole;
      heroPool: string[];
      vodUrl: string;
      vodTitle: string;
      durationSec: number;
      submittedAt: string;
      revealedAt: string | null;
      reviews: Array<{
        reviewer: string;
        scores: RubricScores;
        summary: string;
      }>;
    }> = [
      {
        id: 'try-409',
        code: 'TR-409',
        playerId: 'plr-01',
        handle: 'KaveriBall',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        isNri: 0,
        pastOrgs: 'Chennai Scrim Collective (Zero Big-Org Connections)',
        discordTag: 'kaveriball#044',
        game: 'OW2',
        role: 'Tank',
        heroPool: ['Wrecking Ball', 'Winston', 'D.Va'],
        vodUrl: 'https://youtu.be/merit-vod-tr409-ilios',
        vodTitle: 'Ilios Well & Ruins — 4.3k Scrim Dive Staging POV',
        durationSec: 842,
        submittedAt: hoursAgo(26),
        revealedAt: null,
        reviews: [
          {
            reviewer: 'Coach_Vayu',
            scores: { mechanics: 9.2, positioning: 9.0, commsTiming: 8.8, ultEconomy: 8.5, adaptability: 9.1 },
            summary: 'Insane grapple timing on Well; forces Ana sleep before Tracer commits every single fight.',
          },
          {
            reviewer: 'Scout_Agni',
            scores: { mechanics: 9.0, positioning: 8.9, commsTiming: 9.2, ultEconomy: 8.4, adaptability: 8.9 },
            summary: 'Crisp 3-2-1 countdowns and immediate swap to Winston when enemy counters with Sombra-Brig.',
          },
        ],
      },
      {
        id: 'try-412',
        code: 'TR-412',
        playerId: 'plr-17',
        handle: 'BayAreaResume',
        city: 'San Jose (NRI)',
        regionTag: 'NRI-NA',
        isNri: 1,
        pastOrgs: 'Ex-NA Collegiate T3 Sub (Heavy Resume)',
        discordTag: 'bayresume#990',
        game: 'OW2',
        role: 'DPS',
        heroPool: ['Genji', 'Tracer', 'Echo'],
        vodUrl: 'https://youtu.be/merit-vod-tr412-kingsrow',
        vodTitle: "King's Row Attack/Defense — Flex DPS Scrim Block",
        durationSec: 790,
        submittedAt: hoursAgo(22),
        revealedAt: null,
        reviews: [
          {
            reviewer: 'Coach_Vayu',
            scores: { mechanics: 7.4, positioning: 5.8, commsTiming: 5.5, ultEconomy: 5.2, adaptability: 5.6 },
            summary: 'Dry blades into Zen Transcendence twice on Streets phase; refuses to sync engage with Tank.',
          },
          {
            reviewer: 'Analyst_Kora',
            scores: { mechanics: 7.2, positioning: 6.0, commsTiming: 5.9, ultEconomy: 5.4, adaptability: 5.8 },
            summary: 'Flashy mechanics in isolated duels, but poor macro discipline and zero off-angle peels for backline.',
          },
        ],
      },
      {
        id: 'try-415',
        code: 'TR-415',
        playerId: 'plr-03',
        handle: 'NammaJett',
        city: 'Bengaluru',
        regionTag: 'IND-SOUTH',
        isNri: 0,
        pastOrgs: 'Koramangala LAN Club',
        discordTag: 'nammajett#8080',
        game: 'Valorant',
        role: 'DPS',
        heroPool: ['Jett', 'Raze', 'Neon'],
        vodUrl: 'https://youtu.be/merit-vod-tr415-ascent',
        vodTitle: 'Ascent Ranked / Scrim Entry — A-Main & Mid Control',
        durationSec: 1120,
        submittedAt: hoursAgo(40),
        revealedAt: hoursAgo(10),
        reviews: [
          {
            reviewer: 'Coach_Vayu',
            scores: { mechanics: 9.4, positioning: 8.8, commsTiming: 8.6, ultEconomy: 8.7, adaptability: 9.0 },
            summary: 'Text-book dash-smoke spacing on A-Site; consistently creates 2-man trade space.',
          },
          {
            reviewer: 'Scout_Agni',
            scores: { mechanics: 9.1, positioning: 8.9, commsTiming: 9.0, ultEconomy: 8.4, adaptability: 8.8 },
            summary: 'Vocal mid-round caller even on Duelist; immediately adapts Operator angles when pressured.',
          },
          {
            reviewer: 'Analyst_Kora',
            scores: { mechanics: 9.3, positioning: 8.7, commsTiming: 8.9, ultEconomy: 8.6, adaptability: 9.1 },
            summary: 'Zero ego peeking on post-plants. Clear S-Tier starter on pure merit.',
          },
        ],
      },
      {
        id: 'try-418',
        code: 'TR-418',
        playerId: 'plr-02',
        handle: 'FilterKaapiAna',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        isNri: 0,
        pastOrgs: 'Mylapore Five',
        discordTag: 'kaapiana#4401',
        game: 'OW2',
        role: 'Support',
        heroPool: ['Ana', 'Kiriko', 'Zenyatta'],
        vodUrl: 'https://youtu.be/merit-vod-tr418-lijiang',
        vodTitle: 'Lijiang Tower Control — Anti-Nade & Nano Tracking POV',
        durationSec: 715,
        submittedAt: hoursAgo(50),
        revealedAt: hoursAgo(14),
        reviews: [
          {
            reviewer: 'Coach_Vayu',
            scores: { mechanics: 8.8, positioning: 9.3, commsTiming: 9.4, ultEconomy: 9.5, adaptability: 8.9 },
            summary: 'Tracks enemy Shatter and Blade down to 5% accuracy; high-ground rotation discipline is elite.',
          },
          {
            reviewer: 'Scout_Agni',
            scores: { mechanics: 8.7, positioning: 9.1, commsTiming: 9.2, ultEconomy: 9.3, adaptability: 8.8 },
            summary: 'Never wastes sleep dart; hits decisive anti-nades through choke windows.',
          },
          {
            reviewer: 'Analyst_Kora',
            scores: { mechanics: 8.9, positioning: 9.0, commsTiming: 9.3, ultEconomy: 9.2, adaptability: 9.0 },
            summary: 'Calm IGL cadence under dive pressure. Instant roster core.',
          },
        ],
      },
      {
        id: 'try-421',
        code: 'TR-421',
        playerId: 'plr-20',
        handle: 'HitechSpidey',
        city: 'Hyderabad',
        regionTag: 'IND-SOUTH',
        isNri: 0,
        pastOrgs: 'Gachibowli Grinders',
        discordTag: 'hitechspidey#500',
        game: 'Marvel Rivals',
        role: 'DPS',
        heroPool: ['Spider-Man', 'Psylocke', 'Magik'],
        vodUrl: 'https://youtu.be/merit-vod-tr421-shibuya',
        vodTitle: 'Shin-Shibuya Convergence — Backline Disruption POV',
        durationSec: 654,
        submittedAt: hoursAgo(12),
        revealedAt: null,
        reviews: [
          {
            reviewer: 'Coach_Vayu',
            scores: { mechanics: 9.5, positioning: 8.6, commsTiming: 8.4, ultEconomy: 8.2, adaptability: 8.8 },
            summary: 'Web-zip cancel combos delete Luna Snow before teamfight opens; clean retreat paths.',
          },
        ],
      },
      {
        id: 'try-424',
        code: 'TR-424',
        playerId: 'plr-06',
        handle: 'BandraSmoke',
        city: 'Mumbai',
        regionTag: 'IND-WEST',
        isNri: 0,
        pastOrgs: 'WestCoast Mix',
        discordTag: 'bandrasmoke#992',
        game: 'Valorant',
        role: 'Support',
        heroPool: ['Omen', 'Brimstone', 'Astra'],
        vodUrl: 'https://youtu.be/merit-vod-tr424-haven',
        vodTitle: 'Haven Controller IGL — Retake Smokes & Paranoia Timing',
        durationSec: 980,
        submittedAt: hoursAgo(5),
        revealedAt: null,
        reviews: [],
      },
    ];

    for (const t of seedTryouts) {
      insertTryout.run(
        t.id,
        t.code,
        t.playerId,
        t.handle,
        t.city,
        t.regionTag,
        t.isNri,
        t.pastOrgs,
        t.discordTag,
        t.game,
        t.role,
        JSON.stringify(t.heroPool),
        t.vodUrl,
        t.vodTitle,
        t.durationSec,
        t.submittedAt,
        t.revealedAt
      );
      t.reviews.forEach((rev, idx) => {
        const ws = computeWeightedMeritScore(rev.scores);
        insertReview.run(
          `rev-${t.id}-${idx + 1}`,
          t.id,
          rev.reviewer,
          rev.scores.mechanics,
          rev.scores.positioning,
          rev.scores.commsTiming,
          rev.scores.ultEconomy,
          rev.scores.adaptability,
          ws,
          rev.summary,
          hoursAgo(18 - idx * 3)
        );
      });
    }

    // Seed PUG match history
    const insertPug = this.db.prepare(`
      INSERT INTO pug_matches (id, game, map_name, team_a_json, team_b_json, winner, win_prob_a, rating_delta_pre, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPug.run(
      'pug-seed-1',
      'OW2',
      "King's Row",
      JSON.stringify([
        { playerId: 'plr-01', handle: 'KaveriBall', ratingBefore: 1898, ratingDelta: 14 },
        { playerId: 'plr-04', handle: 'VadaPavTracer', ratingBefore: 1869, ratingDelta: 13 },
        { playerId: 'plr-05', handle: 'DilliDash', ratingBefore: 1751, ratingDelta: 14 },
        { playerId: 'plr-08', handle: 'MarinaMercy', ratingBefore: 1733, ratingDelta: 15 },
        { playerId: 'plr-16', handle: 'JayanagarLucio', ratingBefore: 1785, ratingDelta: 13 },
      ]),
      JSON.stringify([
        { playerId: 'plr-10', handle: 'DeccanRein', ratingBefore: 1829, ratingDelta: -14 },
        { playerId: 'plr-03', handle: 'NammaJett', ratingBefore: 1858, ratingDelta: -14 },
        { playerId: 'plr-11', handle: 'PuneWidow', ratingBefore: 1794, ratingDelta: -14 },
        { playerId: 'plr-02', handle: 'FilterKaapiAna', ratingBefore: 1882, ratingDelta: -14 },
        { playerId: 'plr-12', handle: 'KochiKiri', ratingBefore: 1846, ratingDelta: -14 },
      ]),
      'A',
      0.4912,
      5.2,
      hoursAgo(6)
    );
    insertPug.run(
      'pug-seed-2',
      'Valorant',
      'Ascent',
      JSON.stringify([
        { playerId: 'plr-03', handle: 'NammaJett', ratingBefore: 1928, ratingDelta: 12 },
        { playerId: 'plr-06', handle: 'BandraSmoke', ratingBefore: 1864, ratingDelta: 12 },
        { playerId: 'plr-13', handle: 'HowrahSova', ratingBefore: 1817, ratingDelta: 13 },
        { playerId: 'plr-11', handle: 'PuneWidow', ratingBefore: 1727, ratingDelta: 13 },
        { playerId: 'plr-14', handle: 'TeynampetZarya', ratingBefore: 1656, ratingDelta: 14 },
      ]),
      JSON.stringify([
        { playerId: 'plr-09', handle: 'IndiranagarOmen', ratingBefore: 1903, ratingDelta: -13 },
        { playerId: 'plr-05', handle: 'DilliDash', ratingBefore: 1868, ratingDelta: -13 },
        { playerId: 'plr-04', handle: 'VadaPavTracer', ratingBefore: 1818, ratingDelta: -13 },
        { playerId: 'plr-07', handle: 'CyberabadFlex', ratingBefore: 1786, ratingDelta: -14 },
        { playerId: 'plr-19', handle: 'ColabaBap', ratingBefore: 1801, ratingDelta: -13 },
      ]),
      'A',
      0.5048,
      3.8,
      hoursAgo(3)
    );

    // Seed Weekend Cup Tournament (8-team Double Elimination OW2 + Single Elim Valorant)
    const owTeams: TournamentTeam[] = [
      { id: 'tm-1', name: 'Chennai Dive Syndicate', tag: 'CDS', seed: 1, city: 'Chennai', playerIds: ['plr-01', 'plr-02'], avgRating: 1890 },
      { id: 'tm-2', name: 'Mumbai Flashpoint', tag: 'MFP', seed: 2, city: 'Mumbai', playerIds: ['plr-04', 'plr-06'], avgRating: 1806 },
      { id: 'tm-3', name: 'Bengaluru Apex Five', tag: 'BAF', seed: 3, city: 'Bengaluru', playerIds: ['plr-03', 'plr-16'], avgRating: 1821 },
      { id: 'tm-4', name: 'Deccan Vanguard', tag: 'DCV', seed: 4, city: 'Hyderabad', playerIds: ['plr-07', 'plr-10'], avgRating: 1804 },
      { id: 'tm-5', name: 'Kochi Tidebreakers', tag: 'KTB', seed: 5, city: 'Kochi', playerIds: ['plr-12', 'plr-08'], avgRating: 1790 },
      { id: 'tm-6', name: 'Pune Precision', tag: 'PNP', seed: 6, city: 'Pune', playerIds: ['plr-11', 'plr-19'], avgRating: 1720 },
      { id: 'tm-7', name: 'Delhi Skybreakers', tag: 'DSB', seed: 7, city: 'New Delhi', playerIds: ['plr-05', 'plr-15'], avgRating: 1721 },
      { id: 'tm-8', name: 'Madras Ironwall', tag: 'MIW', seed: 8, city: 'Chennai', playerIds: ['plr-14', 'plr-18'], avgRating: 1723 },
    ];

    let owCup = createTournamentBracket({
      id: 'cup-ow2-s1',
      name: 'Merit.gg India Weekend Cup #14 — OW2 Open',
      game: 'OW2',
      format: 'DOUBLE_ELIM',
      teams: owTeams,
    });
    // Report 2 Quarterfinals so the bracket looks alive with ready Upper Semis & Lower R1!
    owCup = reportBracketMatchScore(owCup, 'UQ-1', 2, 0).tournament;
    owCup = reportBracketMatchScore(owCup, 'UQ-2', 2, 1).tournament;

    const valTeams: TournamentTeam[] = [
      { id: 'vtm-1', name: 'Namma Five', tag: 'NMA', seed: 1, city: 'Bengaluru', playerIds: ['plr-03', 'plr-09'], avgRating: 1915 },
      { id: 'vtm-2', name: 'Bandra Protocol', tag: 'BDP', seed: 2, city: 'Mumbai', playerIds: ['plr-06', 'plr-04'], avgRating: 1840 },
      { id: 'vtm-3', name: 'NCR Clutchers', tag: 'NCR', seed: 3, city: 'New Delhi', playerIds: ['plr-05', 'plr-15'], avgRating: 1805 },
      { id: 'vtm-4', name: 'Howrah Lineups', tag: 'HWR', seed: 4, city: 'Kolkata', playerIds: ['plr-13', 'plr-19'], avgRating: 1809 },
      { id: 'vtm-5', name: 'Cyberabad Protocol', tag: 'CYB', seed: 5, city: 'Hyderabad', playerIds: ['plr-07', 'plr-20'], avgRating: 1751 },
      { id: 'vtm-6', name: 'Marina Sentinels', tag: 'MRN', seed: 6, city: 'Chennai', playerIds: ['plr-02', 'plr-14'], avgRating: 1677 },
      { id: 'vtm-7', name: 'Pune Operators', tag: 'POP', seed: 7, city: 'Pune', playerIds: ['plr-11', 'plr-12'], avgRating: 1727 },
      { id: 'vtm-8', name: 'Malabar Sparks', tag: 'MLS', seed: 8, city: 'Kochi', playerIds: ['plr-08', 'plr-16'], avgRating: 1660 },
    ];

    let valCup = createTournamentBracket({
      id: 'cup-val-s1',
      name: 'Merit.gg India Saturday Spike Cup #09',
      game: 'Valorant',
      format: 'SINGLE_ELIM',
      teams: valTeams,
    });
    valCup = reportBracketMatchScore(valCup, 'QF-1', 2, 0).tournament;

    const insertCup = this.db.prepare(`
      INSERT INTO tournaments (id, name, game, format, status, champion_team_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCup.run(owCup.id, owCup.name, owCup.game, owCup.format, owCup.status, owCup.championTeamId, JSON.stringify(owCup), hoursAgo(10));
    insertCup.run(valCup.id, valCup.name, valCup.game, valCup.format, valCup.status, valCup.championTeamId, JSON.stringify(valCup), hoursAgo(8));

    // Seed Live Map-Veto Rooms
    let owVeto = createVetoRoom({
      id: 'veto-ow2-live',
      title: 'Weekend Cup #14 — Upper Semi 1 (BO3)',
      game: 'OW2',
      format: 'BO3',
      teamA: 'Chennai Dive Syndicate',
      teamB: 'Deccan Vanguard',
      turnDurationSec: 45,
    });
    owVeto = applyVetoAction(owVeto, 'A', 'Route 66');
    owVeto = applyVetoAction(owVeto, 'B', 'Watchpoint: Gibraltar');

    const valVeto = createVetoRoom({
      id: 'veto-val-live',
      title: 'Saturday Spike Cup — Quarterfinal 2 (BO3)',
      game: 'Valorant',
      format: 'BO3',
      teamA: 'Bandra Protocol',
      teamB: 'Pune Operators',
      turnDurationSec: 45,
    });

    const insertVeto = this.db.prepare(`
      INSERT INTO veto_rooms (id, title, game, format, status, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertVeto.run(owVeto.id, owVeto.title, owVeto.game, owVeto.format, owVeto.status, JSON.stringify(owVeto), hoursAgo(1));
    insertVeto.run(valVeto.id, valVeto.title, valVeto.game, valVeto.format, valVeto.status, JSON.stringify(valVeto), hoursAgo(1));

    // Seed Timestamped VOD Coaching Notes
    const insertNote = this.db.prepare(`
      INSERT INTO coaching_notes (id, tryout_id, candidate_code, game, map_name, timestamp_sec, category, author, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seedNotes: Array<[string, string | null, string | null, GameTitle, string, number, CoachingNote['category'], string, string]> = [
      ['note-1', 'try-409', 'TR-409', 'OW2', 'Ilios', 134, 'Positioning', 'Coach_Vayu', 'High-ground staging above Well forces enemy Ana to burn sleep early; textbook Ball setup.', ],
      ['note-2', 'try-409', 'TR-409', 'OW2', 'Ilios', 287, 'Ult Economy', 'Scout_Agni', 'Mines deployed before Piledriver slams — guarantees 2 kills without needing Nano.', ],
      ['note-3', 'try-412', 'TR-412', 'OW2', "King's Row", 195, 'Ult Economy', 'Coach_Vayu', 'Pulled Dragonblade while enemy Zen had 100% Transcendence and no Ana anti-nade ready.', ],
      ['note-4', 'try-415', 'TR-415', 'Valorant', 'Ascent', 342, 'Comms', 'Analyst_Kora', 'Crisp A-Tree smoke call 2s prior to Jett dash; zero hesitation on site entry.', ],
      ['note-5', 'try-421', 'TR-421', 'Marvel Rivals', 'Tokyo 2099: Shin-Shibuya', 168, 'Micro', 'Coach_Vayu', 'Web-swing cancel off billboard onto Luna Snow; saves swing charge for clean exit.', ],
    ];
    for (const n of seedNotes) {
      insertNote.run(n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7], n[8], hoursAgo(4));
    }
  }

  private seedScrimsIfEmpty(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM scrim_logs').get() as { c: number };
    if (countRow.c > 0) return;

    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();

    const insertScrim = this.db.prepare(`
      INSERT INTO scrim_logs (id, game, opponent, map_name, score_us, score_them, result, mvp, key_mistake, next_scrim_drill, coach_author, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedScrims: Array<[string, GameTitle, string, string, number, number, 'WIN' | 'LOSS' | 'DRAW', string, string, string, string, string]> = [
      [
        'scrim-seed-1',
        'OW2',
        'Deccan Vanguard',
        'Ilios',
        2,
        1,
        'WIN',
        'KaveriBall',
        'Over-committed Nano + Mines on Ruins fight #3 when enemy Kiriko still had Suzu off cooldown.',
        'Run 15-min cooldown-tracking drill: call enemy Suzu/Sleep before 3-2-1 Piledriver commit.',
        'Coach_Vayu',
        hoursAgo(5),
      ],
      [
        'scrim-seed-2',
        'Valorant',
        'Bandra Protocol',
        'Ascent',
        11,
        13,
        'LOSS',
        'NammaJett',
        'Lost 3 post-plant rounds on Site A due to dry-peeking Tree without Omen Paranoia flash.',
        'Drill A-Site crossfire holds (Gen + Hell) & delayed swing timing on spike tap audio.',
        'Analyst_Kora',
        hoursAgo(9),
      ],
      [
        'scrim-seed-3',
        'Marvel Rivals',
        'Gachibowli Grinders',
        'Tokyo 2099: Shin-Shibuya',
        3,
        1,
        'WIN',
        'HitechSpidey',
        'Slow backline peel when enemy Venom dove Luna Snow during first checkpoint push.',
        'Practice Magneto bubble timing + off-angle Spider-Man peel reset before re-engaging.',
        'Coach_Tarun',
        hoursAgo(14),
      ],
    ];

    for (const s of seedScrims) {
      insertScrim.run(...s);
    }
  }

  // ---- Players & Ladder ----

  public listPlayers(): Player[] {
    const rows = this.db.prepare('SELECT * FROM players ORDER BY handle ASC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      handle: String(r.handle),
      city: String(r.city),
      regionTag: String(r.region_tag),
      primaryRole: r.primary_role as PlayerRole,
      secondaryRole: r.secondary_role as PlayerRole,
      heroPool: JSON.parse(String(r.hero_pool_json)) as string[],
      isNri: Boolean(r.is_nri),
      pastOrgs: String(r.past_orgs),
      discordTag: String(r.discord_tag),
      createdAt: String(r.created_at),
    }));
  }

  public createPlayer(input: {
    handle: string;
    city: string;
    regionTag?: string;
    primaryRole: PlayerRole;
    secondaryRole?: PlayerRole;
    heroPool: string[];
    isNri?: boolean;
    pastOrgs?: string;
    discordTag?: string;
  }): Player {
    const id = `plr-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const secondaryRole = input.secondaryRole ?? 'Flex';
    const regionTag = input.regionTag?.trim() || 'IND-SOUTH';
    const handle = input.handle.trim();
    const city = input.city.trim();
    const pastOrgs = input.pastOrgs?.trim() || 'Independent';
    const discordTag = input.discordTag?.trim() || '';

    this.runInTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO players (id, handle, city, region_tag, primary_role, secondary_role, hero_pool_json, is_nri, past_orgs, discord_tag, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          handle,
          city,
          regionTag,
          input.primaryRole,
          secondaryRole,
          JSON.stringify(input.heroPool),
          input.isNri ? 1 : 0,
          pastOrgs,
          discordTag,
          now
        );

      const insertRating = this.db.prepare(
        `INSERT INTO player_ratings (id, player_id, game, rating, rd, volatility, wins, losses, streak, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`
      );
      for (const game of ['OW2', 'Valorant', 'Marvel Rivals'] as GameTitle[]) {
        insertRating.run(`${id}-${game}`, id, game, DEFAULT_RATING, DEFAULT_RD, DEFAULT_VOLATILITY, now);
      }
    });

    return {
      id,
      handle,
      city,
      regionTag,
      primaryRole: input.primaryRole,
      secondaryRole,
      heroPool: input.heroPool,
      isNri: Boolean(input.isNri),
      pastOrgs,
      discordTag,
      createdAt: now,
    };
  }

  public getLadder(game: GameTitle): LadderEntry[] {
    const rows = this.db
      .prepare(
        `SELECT pr.*, p.handle, p.city, p.primary_role, p.secondary_role, p.hero_pool_json
         FROM player_ratings pr
         JOIN players p ON p.id = pr.player_id
         WHERE pr.game = ?
         ORDER BY pr.rating DESC, pr.rd ASC`
      )
      .all(game) as Array<Record<string, unknown>>;

    return rows.map((r, idx) => {
      const wins = Number(r.wins);
      const losses = Number(r.losses);
      const total = wins + losses;
      const rating = Number(r.rating);
      return {
        id: String(r.id),
        playerId: String(r.player_id),
        game: r.game as GameTitle,
        rating,
        rd: Number(r.rd),
        volatility: Number(r.volatility),
        wins,
        losses,
        streak: Number(r.streak),
        updatedAt: String(r.updated_at),
        handle: String(r.handle),
        city: String(r.city),
        primaryRole: r.primary_role as PlayerRole,
        secondaryRole: r.secondary_role as PlayerRole,
        heroPool: JSON.parse(String(r.hero_pool_json)) as string[],
        meritRank: idx + 1,
        tier: classifyMeritTier(rating),
        winRate: total > 0 ? Math.round((wins / total) * 1000) / 10 : 0,
      };
    });
  }

  public getPlayerRating(playerId: string, game: GameTitle): PlayerRating | null {
    const r = this.db
      .prepare('SELECT * FROM player_ratings WHERE player_id = ? AND game = ?')
      .get(playerId, game) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      playerId: String(r.player_id),
      game: r.game as GameTitle,
      rating: Number(r.rating),
      rd: Number(r.rd),
      volatility: Number(r.volatility),
      wins: Number(r.wins),
      losses: Number(r.losses),
      streak: Number(r.streak),
      updatedAt: String(r.updated_at),
    };
  }

  /**
   * Updates Glicko-2 ratings for all players on winningTeamIds vs losingTeamIds.
   * Enforces unique, disjoint team rosters to prevent multi-update rating inflation.
   */
  public applyTeamMatchGlicko2(
    game: GameTitle,
    winningPlayerIds: string[],
    losingPlayerIds: string[]
  ): Array<{ playerId: string; ratingBefore: number; ratingAfter: number; ratingDelta: number }> {
    const winSet = new Set(winningPlayerIds);
    const loseSet = new Set(losingPlayerIds);
    if (winSet.size !== winningPlayerIds.length || loseSet.size !== losingPlayerIds.length) {
      throw new Error('Duplicate player IDs are not permitted within a team roster.');
    }
    for (const id of winSet) {
      if (loseSet.has(id)) {
        throw new Error(`Player "${id}" cannot be listed on both winning and losing teams.`);
      }
    }

    const winRatings = winningPlayerIds
      .map((id) => this.getPlayerRating(id, game))
      .filter((r): r is PlayerRating => r !== null);
    const loseRatings = losingPlayerIds
      .map((id) => this.getPlayerRating(id, game))
      .filter((r): r is PlayerRating => r !== null);

    if (winRatings.length === 0 || loseRatings.length === 0) return [];

    const avgWin = winRatings.reduce((s, r) => s + r.rating, 0) / winRatings.length;
    const avgWinRd = Math.sqrt(winRatings.reduce((s, r) => s + r.rd * r.rd, 0) / winRatings.length);
    const avgLose = loseRatings.reduce((s, r) => s + r.rating, 0) / loseRatings.length;
    const avgLoseRd = Math.sqrt(loseRatings.reduce((s, r) => s + r.rd * r.rd, 0) / loseRatings.length);

    const now = new Date().toISOString();
    const updateStmt = this.db.prepare(
      `UPDATE player_ratings
       SET rating = ?, rd = ?, volatility = ?, wins = ?, losses = ?, streak = ?, updated_at = ?
       WHERE player_id = ? AND game = ?`
    );

    const changes: Array<{ playerId: string; ratingBefore: number; ratingAfter: number; ratingDelta: number }> = [];

    for (const p of winRatings) {
      const updated = updateGlicko2Rating(
        { rating: p.rating, rd: p.rd, volatility: p.volatility },
        [{ opponentRating: avgLose, opponentRd: avgLoseRd, score: 1 }]
      );
      const nextStreak = p.streak >= 0 ? p.streak + 1 : 1;
      updateStmt.run(
        updated.rating,
        updated.rd,
        updated.volatility,
        p.wins + 1,
        p.losses,
        nextStreak,
        now,
        p.playerId,
        game
      );
      changes.push({
        playerId: p.playerId,
        ratingBefore: p.rating,
        ratingAfter: updated.rating,
        ratingDelta: updated.ratingDelta,
      });
    }

    for (const p of loseRatings) {
      const updated = updateGlicko2Rating(
        { rating: p.rating, rd: p.rd, volatility: p.volatility },
        [{ opponentRating: avgWin, opponentRd: avgWinRd, score: 0 }]
      );
      const nextStreak = p.streak <= 0 ? p.streak - 1 : -1;
      updateStmt.run(
        updated.rating,
        updated.rd,
        updated.volatility,
        p.wins,
        p.losses + 1,
        nextStreak,
        now,
        p.playerId,
        game
      );
      changes.push({
        playerId: p.playerId,
        ratingBefore: p.rating,
        ratingAfter: updated.rating,
        ratingDelta: updated.ratingDelta,
      });
    }

    return changes;
  }

  public recordPugMatch(params: {
    game: GameTitle;
    mapName: string;
    teamAIds: string[];
    teamBIds: string[];
    winner: 'A' | 'B';
  }): PugHistoryRecord {
    const teamAIds = params.teamAIds.map((id) => id.trim());
    const teamBIds = params.teamBIds.map((id) => id.trim());

    if (teamAIds.length < 2 || teamBIds.length < 2) {
      throw new Error('Both teams must contain at least 2 players.');
    }
    if (teamAIds.length !== teamBIds.length) {
      throw new Error('Team A and Team B must have equal player counts.');
    }

    const setA = new Set(teamAIds);
    const setB = new Set(teamBIds);
    if (setA.size !== teamAIds.length || setB.size !== teamBIds.length) {
      throw new Error('Duplicate player IDs are not allowed within Team A or Team B.');
    }
    const combined = new Set([...teamAIds, ...teamBIds]);
    if (combined.size !== teamAIds.length + teamBIds.length) {
      throw new Error('Team A and Team B must be disjoint — no player can appear on both teams.');
    }

    const cleanMapName = params.mapName.trim();
    if (cleanMapName.length < 2) {
      throw new Error('Map name must be at least 2 characters.');
    }

    return this.runInTransaction(() => {
      const ladder = this.getLadder(params.game);
      const byId = new Map(ladder.map((e) => [e.playerId, e]));
      const teamAEntries = teamAIds.map((id) => byId.get(id)).filter((e): e is LadderEntry => Boolean(e));
      const teamBEntries = teamBIds.map((id) => byId.get(id)).filter((e): e is LadderEntry => Boolean(e));

      if (teamAEntries.length !== teamAIds.length || teamBEntries.length !== teamBIds.length) {
        throw new Error('All team player IDs must belong to valid registered players on the ladder.');
      }

      const pred = predictTeamWinProbability(teamAEntries, teamBEntries);
      const ratingDeltaPre = Math.round(Math.abs(pred.avgA - pred.avgB) * 100) / 100;

      const changes =
        params.winner === 'A'
          ? this.applyTeamMatchGlicko2(params.game, teamAIds, teamBIds)
          : this.applyTeamMatchGlicko2(params.game, teamBIds, teamAIds);

      const changeMap = new Map(changes.map((c) => [c.playerId, c]));
      const teamASummary = teamAEntries.map((e) => ({
        playerId: e.playerId,
        handle: e.handle,
        ratingBefore: e.rating,
        ratingDelta: changeMap.get(e.playerId)?.ratingDelta ?? 0,
      }));
      const teamBSummary = teamBEntries.map((e) => ({
        playerId: e.playerId,
        handle: e.handle,
        ratingBefore: e.rating,
        ratingDelta: changeMap.get(e.playerId)?.ratingDelta ?? 0,
      }));

      const id = `pug-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      this.db
        .prepare(
          `INSERT INTO pug_matches (id, game, map_name, team_a_json, team_b_json, winner, win_prob_a, rating_delta_pre, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          params.game,
          cleanMapName,
          JSON.stringify(teamASummary),
          JSON.stringify(teamBSummary),
          params.winner,
          pred.winProbA,
          ratingDeltaPre,
          now
        );

      return {
        id,
        game: params.game,
        mapName: cleanMapName,
        teamA: teamASummary,
        teamB: teamBSummary,
        winner: params.winner,
        winProbA: pred.winProbA,
        ratingDeltaPreMatch: ratingDeltaPre,
        createdAt: now,
      };
    });
  }

  public listPugHistory(game?: GameTitle): PugHistoryRecord[] {
    const rows = game
      ? (this.db.prepare('SELECT * FROM pug_matches WHERE game = ? ORDER BY created_at DESC LIMIT 20').all(game) as Array<
          Record<string, unknown>
        >)
      : (this.db.prepare('SELECT * FROM pug_matches ORDER BY created_at DESC LIMIT 20').all() as Array<
          Record<string, unknown>
        >);

    return rows.map((r) => ({
      id: String(r.id),
      game: r.game as GameTitle,
      mapName: String(r.map_name),
      teamA: JSON.parse(String(r.team_a_json)),
      teamB: JSON.parse(String(r.team_b_json)),
      winner: r.winner as 'A' | 'B',
      winProbA: Number(r.win_prob_a),
      ratingDeltaPreMatch: Number(r.rating_delta_pre),
      createdAt: String(r.created_at),
    }));
  }

  // ---- Blind Tryout Engine ----

  private mapTryoutRow(r: Record<string, unknown>): TryoutSubmissionRow {
    return {
      id: String(r.id),
      candidateCode: String(r.candidate_code),
      playerId: r.player_id ? String(r.player_id) : null,
      playerHandle: String(r.player_handle),
      city: String(r.city),
      regionTag: String(r.region_tag),
      isNri: Number(r.is_nri),
      pastOrgs: String(r.past_orgs),
      discordTag: String(r.discord_tag),
      game: r.game as GameTitle,
      role: r.role as PlayerRole,
      heroPoolJson: String(r.hero_pool_json),
      vodUrl: String(r.vod_url),
      vodTitle: String(r.vod_title),
      durationSec: Number(r.duration_sec),
      submittedAt: String(r.submitted_at),
      revealedAt: r.revealed_at ? String(r.revealed_at) : null,
    };
  }

  private mapReviewRow(r: Record<string, unknown>): TryoutReviewRow {
    return {
      id: String(r.id),
      tryoutId: String(r.tryout_id),
      reviewerAlias: String(r.reviewer_alias),
      mechanics: Number(r.mechanics),
      positioning: Number(r.positioning),
      commsTiming: Number(r.comms_timing),
      ultEconomy: Number(r.ult_economy),
      adaptability: Number(r.adaptability),
      weightedScore: Number(r.weighted_score),
      summary: String(r.summary),
      createdAt: String(r.created_at),
    };
  }

  public listTryouts(game?: GameTitle): TryoutPublicView[] {
    const rows = game
      ? (this.db.prepare('SELECT * FROM tryouts WHERE game = ? ORDER BY submitted_at DESC').all(game) as Array<
          Record<string, unknown>
        >)
      : (this.db.prepare('SELECT * FROM tryouts ORDER BY submitted_at DESC').all() as Array<Record<string, unknown>>);

    const reviewStmt = this.db.prepare('SELECT * FROM tryout_reviews WHERE tryout_id = ? ORDER BY created_at ASC');
    return rows.map((r) => {
      const tryout = this.mapTryoutRow(r);
      const reviews = (reviewStmt.all(tryout.id) as Array<Record<string, unknown>>).map((rr) => this.mapReviewRow(rr));
      return sanitizeTryoutForView(tryout, reviews);
    });
  }

  public getTryoutById(id: string): TryoutPublicView | null {
    const r = this.db.prepare('SELECT * FROM tryouts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    const tryout = this.mapTryoutRow(r);
    const reviews = (
      this.db.prepare('SELECT * FROM tryout_reviews WHERE tryout_id = ? ORDER BY created_at ASC').all(id) as Array<
        Record<string, unknown>
      >
    ).map((rr) => this.mapReviewRow(rr));
    return sanitizeTryoutForView(tryout, reviews);
  }

  public getTryoutByIdOrCode(identifier: string): TryoutPublicView | null {
    const clean = identifier.trim();
    const r = this.db
      .prepare('SELECT * FROM tryouts WHERE id = ? OR UPPER(candidate_code) = UPPER(?)')
      .get(clean, clean) as Record<string, unknown> | undefined;
    if (!r) return null;
    const tryout = this.mapTryoutRow(r);
    const reviews = (
      this.db.prepare('SELECT * FROM tryout_reviews WHERE tryout_id = ? ORDER BY created_at ASC').all(tryout.id) as Array<
        Record<string, unknown>
      >
    ).map((rr) => this.mapReviewRow(rr));
    return sanitizeTryoutForView(tryout, reviews);
  }

  public createTryout(input: {
    playerHandle: string;
    city: string;
    regionTag?: string;
    isNri?: boolean;
    pastOrgs?: string;
    discordTag?: string;
    game: GameTitle;
    role: PlayerRole;
    heroPool: string[];
    vodUrl: string;
    vodTitle: string;
    durationSec?: number;
  }): TryoutPublicView {
    const cleanVodUrl = input.vodUrl.trim();
    let parsedVod: URL;
    try {
      parsedVod = new URL(cleanVodUrl);
    } catch {
      throw new Error('vodUrl must be a valid http:// or https:// URL.');
    }
    if (parsedVod.protocol !== 'https:' && parsedVod.protocol !== 'http:') {
      throw new Error('vodUrl must use http:// or https:// protocol.');
    }

    const id = `try-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(
      `INSERT INTO tryouts (id, candidate_code, player_id, player_handle, city, region_tag, is_nri, past_orgs, discord_tag, game, role, hero_pool_json, vod_url, vod_title, duration_sec, submitted_at, revealed_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    );

    // Collision-resistant 24-bit hex code (16.7M space) with UNIQUE retry loop
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateCode = `TR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      try {
        insertStmt.run(
          id,
          candidateCode,
          input.playerHandle.trim(),
          input.city.trim(),
          input.regionTag?.trim() || 'IND-SOUTH',
          input.isNri ? 1 : 0,
          input.pastOrgs?.trim() || 'Independent',
          input.discordTag?.trim() || '',
          input.game,
          input.role,
          JSON.stringify(input.heroPool),
          cleanVodUrl,
          input.vodTitle.trim(),
          input.durationSec ?? 720,
          now
        );
        return this.getTryoutById(id)!;
      } catch (err) {
        const msg = (err as Error).message ?? '';
        if (msg.includes('UNIQUE') && msg.includes('candidate_code') && attempt < 9) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Unable to allocate a unique candidate code. Please retry.');
  }

  public addTryoutReview(
    tryoutId: string,
    input: {
      reviewerAlias: string;
      scores: RubricScores;
      summary: string;
    }
  ): { tryout: TryoutPublicView; justUnlocked: boolean } {
    const alias = input.reviewerAlias.trim().replace(/\s+/g, ' ');
    if (alias.length < 2) {
      throw new Error('Reviewer alias must be at least 2 non-whitespace characters.');
    }
    const summary = input.summary.trim();
    if (summary.length < 5) {
      throw new Error('Review summary must be at least 5 non-whitespace characters.');
    }

    return this.runInTransaction(() => {
      const existingRow = this.db.prepare('SELECT id FROM tryouts WHERE id = ?').get(tryoutId) as
        | { id: string }
        | undefined;
      if (!existingRow) {
        throw new Error('Tryout candidate not found.');
      }

      const beforeReviews = this.db
        .prepare('SELECT COUNT(*) as c FROM tryout_reviews WHERE tryout_id = ?')
        .get(tryoutId) as { c: number };
      const wasRevealed = beforeReviews.c >= REQUIRED_BLIND_REVIEWS;

      const dup = this.db
        .prepare('SELECT id FROM tryout_reviews WHERE tryout_id = ? AND LOWER(reviewer_alias) = LOWER(?)')
        .get(tryoutId, alias);
      if (dup) {
        throw new Error(`Reviewer "${alias}" has already submitted a blind evaluation for this candidate.`);
      }

      const weightedScore = computeWeightedMeritScore(input.scores);
      const revId = `rev-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      try {
        this.db
          .prepare(
            `INSERT INTO tryout_reviews (id, tryout_id, reviewer_alias, mechanics, positioning, comms_timing, ult_economy, adaptability, weighted_score, summary, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            revId,
            tryoutId,
            alias,
            input.scores.mechanics,
            input.scores.positioning,
            input.scores.commsTiming,
            input.scores.ultEconomy,
            input.scores.adaptability,
            weightedScore,
            summary,
            now
          );
      } catch (err) {
        const msg = (err as Error).message ?? '';
        if (msg.includes('UNIQUE')) {
          throw new Error(`Reviewer "${alias}" has already submitted a blind evaluation for this candidate.`);
        }
        throw err;
      }

      const afterReviews = this.db
        .prepare('SELECT COUNT(*) as c FROM tryout_reviews WHERE tryout_id = ?')
        .get(tryoutId) as { c: number };
      const justUnlocked = !wasRevealed && afterReviews.c >= REQUIRED_BLIND_REVIEWS;
      if (justUnlocked) {
        this.db.prepare('UPDATE tryouts SET revealed_at = ? WHERE id = ?').run(now, tryoutId);
      }

      return {
        tryout: this.getTryoutById(tryoutId)!,
        justUnlocked,
      };
    });
  }

  // ---- Tournaments ----

  public listTournaments(game?: GameTitle): Tournament[] {
    const rows = game
      ? (this.db.prepare('SELECT payload_json FROM tournaments WHERE game = ? ORDER BY created_at DESC').all(game) as Array<{
          payload_json: string;
        }>)
      : (this.db.prepare('SELECT payload_json FROM tournaments ORDER BY created_at DESC').all() as Array<{
          payload_json: string;
        }>);
    return rows.map((r) => JSON.parse(r.payload_json) as Tournament);
  }

  public getTournament(id: string): Tournament | null {
    const row = this.db.prepare('SELECT payload_json FROM tournaments WHERE id = ?').get(id) as
      | { payload_json: string }
      | undefined;
    return row ? (JSON.parse(row.payload_json) as Tournament) : null;
  }

  public createTournament(input: {
    name: string;
    game: GameTitle;
    format: BracketFormat;
    teamNames?: string[];
  }): Tournament {
    const ladder = this.getLadder(input.game);
    const defaultCities = ['Chennai', 'Bengaluru', 'Mumbai', 'Hyderabad', 'New Delhi', 'Pune', 'Kochi', 'Kolkata'];
    const defaultNames = [
      'Chennai Apex',
      'Bengaluru Pulse',
      'Mumbai Rush',
      'Deccan Titans',
      'Delhi Vanguard',
      'Pune Precision',
      'Kochi Wave',
      'Kolkata Spark',
    ];

    const names = input.teamNames && input.teamNames.length === 8 ? input.teamNames : defaultNames;
    const teams: TournamentTeam[] = names.map((name, idx) => {
      const p1 = ladder[(idx * 2) % ladder.length];
      const p2 = ladder[(idx * 2 + 1) % ladder.length];
      const avgRating = p1 && p2 ? Math.round((p1.rating + p2.rating) / 2) : DEFAULT_RATING;
      const tag = name
        .split(/\s+/)
        .map((w) => w[0] ?? '')
        .join('')
        .toUpperCase()
        .slice(0, 3)
        .padEnd(3, 'X');
      return {
        id: `t-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
        name: name.trim(),
        tag,
        seed: idx + 1,
        city: defaultCities[idx % defaultCities.length],
        playerIds: [p1?.playerId, p2?.playerId].filter((x): x is string => Boolean(x)),
        avgRating,
      };
    });

    const tournament = createTournamentBracket({
      id: `cup-${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      game: input.game,
      format: input.format,
      teams,
    });

    this.db
      .prepare(
        `INSERT INTO tournaments (id, name, game, format, status, champion_team_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        tournament.id,
        tournament.name,
        tournament.game,
        tournament.format,
        tournament.status,
        tournament.championTeamId,
        JSON.stringify(tournament),
        tournament.createdAt
      );

    return tournament;
  }

  public reportTournamentMatch(
    tournamentId: string,
    matchId: string,
    scoreA: number,
    scoreB: number
  ): {
    tournament: Tournament;
    glickoChanges: Array<{ playerId: string; ratingBefore: number; ratingAfter: number; ratingDelta: number }>;
  } {
    return this.runInTransaction(() => {
      const existing = this.getTournament(tournamentId);
      if (!existing) throw new Error('Tournament not found.');

      const result = reportBracketMatchScore(existing, matchId, scoreA, scoreB);
      const glickoChanges = this.applyTeamMatchGlicko2(
        existing.game,
        result.winnerTeam.playerIds,
        result.loserTeam.playerIds
      );

      this.db
        .prepare('UPDATE tournaments SET status = ?, champion_team_id = ?, payload_json = ? WHERE id = ?')
        .run(
          result.tournament.status,
          result.tournament.championTeamId,
          JSON.stringify(result.tournament),
          tournamentId
        );

      return { tournament: result.tournament, glickoChanges };
    });
  }

  // ---- Map Veto Rooms ----

  public listVetoRooms(game?: GameTitle): VetoRoom[] {
    const rows = game
      ? (this.db.prepare('SELECT payload_json FROM veto_rooms WHERE game = ? ORDER BY created_at DESC').all(game) as Array<{
          payload_json: string;
        }>)
      : (this.db.prepare('SELECT payload_json FROM veto_rooms ORDER BY created_at DESC').all() as Array<{
          payload_json: string;
        }>);
    return rows.map((r) => JSON.parse(r.payload_json) as VetoRoom);
  }

  public getVetoRoom(id: string): VetoRoom | null {
    const row = this.db.prepare('SELECT payload_json FROM veto_rooms WHERE id = ?').get(id) as
      | { payload_json: string }
      | undefined;
    return row ? (JSON.parse(row.payload_json) as VetoRoom) : null;
  }

  public createVeto(input: {
    title: string;
    game: GameTitle;
    format: VetoFormat;
    teamA: string;
    teamB: string;
    turnDurationSec?: number;
  }): VetoRoom {
    const room = createVetoRoom({
      id: `veto-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      game: input.game,
      format: input.format,
      teamA: input.teamA.trim(),
      teamB: input.teamB.trim(),
      turnDurationSec: input.turnDurationSec ?? 45,
    });

    this.db
      .prepare(
        `INSERT INTO veto_rooms (id, title, game, format, status, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(room.id, room.title, room.game, room.format, room.status, JSON.stringify(room), room.createdAt);

    return room;
  }

  public performVetoAction(roomId: string, team: 'A' | 'B', mapName: string): VetoRoom {
    const existing = this.getVetoRoom(roomId);
    if (!existing) throw new Error('Map veto room not found.');

    const updated = applyVetoAction(existing, team, mapName);
    this.db
      .prepare('UPDATE veto_rooms SET status = ?, payload_json = ? WHERE id = ?')
      .run(updated.status, JSON.stringify(updated), roomId);
    return updated;
  }

  // ---- Timestamped VOD Coaching Notes ----

  public listNotes(tryoutId?: string): CoachingNote[] {
    const rows = tryoutId
      ? (this.db
          .prepare('SELECT * FROM coaching_notes WHERE tryout_id = ? ORDER BY timestamp_sec ASC, created_at DESC')
          .all(tryoutId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM coaching_notes ORDER BY created_at DESC LIMIT 50')
          .all() as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      tryoutId: r.tryout_id ? String(r.tryout_id) : null,
      candidateCode: r.candidate_code ? String(r.candidate_code) : null,
      game: r.game as GameTitle,
      mapName: String(r.map_name),
      timestampSec: Number(r.timestamp_sec),
      category: r.category as CoachingNote['category'],
      author: String(r.author),
      note: String(r.note),
      createdAt: String(r.created_at),
    }));
  }

  public addNote(input: {
    tryoutId?: string | null;
    game: GameTitle;
    mapName: string;
    timestampSec: number;
    category: CoachingNote['category'];
    author: string;
    note: string;
  }): CoachingNote {
    let candidateCode: string | null = null;
    if (input.tryoutId) {
      const tr = this.db.prepare('SELECT candidate_code FROM tryouts WHERE id = ?').get(input.tryoutId) as
        | { candidate_code: string }
        | undefined;
      candidateCode = tr?.candidate_code ?? null;
    }

    const id = `note-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO coaching_notes (id, tryout_id, candidate_code, game, map_name, timestamp_sec, category, author, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.tryoutId ?? null,
        candidateCode,
        input.game,
        input.mapName.trim(),
        Math.max(0, Math.round(input.timestampSec)),
        input.category,
        input.author.trim(),
        input.note.trim(),
        now
      );

    return {
      id,
      tryoutId: input.tryoutId ?? null,
      candidateCode,
      game: input.game,
      mapName: input.mapName.trim(),
      timestampSec: Math.max(0, Math.round(input.timestampSec)),
      category: input.category,
      author: input.author.trim(),
      note: input.note.trim(),
      createdAt: now,
    };
  }

  public deleteNote(id: string): boolean {
    const info = this.db.prepare('DELETE FROM coaching_notes WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  // ---- Coach Scrim Scorecards ----

  public listScrimLogs(game?: GameTitle): ScrimLog[] {
    const rows = game
      ? (this.db
          .prepare('SELECT * FROM scrim_logs WHERE game = ? ORDER BY created_at DESC, rowid DESC LIMIT 50')
          .all(game) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM scrim_logs ORDER BY created_at DESC, rowid DESC LIMIT 50')
          .all() as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      game: r.game as GameTitle,
      opponent: String(r.opponent),
      mapName: String(r.map_name),
      scoreUs: Number(r.score_us),
      scoreThem: Number(r.score_them),
      result: r.result as 'WIN' | 'LOSS' | 'DRAW',
      mvp: String(r.mvp),
      keyMistake: String(r.key_mistake),
      nextScrimDrill: String(r.next_scrim_drill),
      coachAuthor: String(r.coach_author),
      createdAt: String(r.created_at),
    }));
  }

  public getScrimSummary(game?: GameTitle): ScrimSummary {
    const agg = (
      game
        ? this.db
            .prepare(
              `SELECT
                 COUNT(*) AS total,
                 COALESCE(SUM(CASE WHEN result = 'WIN' THEN 1 ELSE 0 END), 0) AS wins,
                 COALESCE(SUM(CASE WHEN result = 'LOSS' THEN 1 ELSE 0 END), 0) AS losses,
                 COALESCE(SUM(CASE WHEN result = 'DRAW' THEN 1 ELSE 0 END), 0) AS draws
               FROM scrim_logs
               WHERE game = ?`
            )
            .get(game)
        : this.db
            .prepare(
              `SELECT
                 COUNT(*) AS total,
                 COALESCE(SUM(CASE WHEN result = 'WIN' THEN 1 ELSE 0 END), 0) AS wins,
                 COALESCE(SUM(CASE WHEN result = 'LOSS' THEN 1 ELSE 0 END), 0) AS losses,
                 COALESCE(SUM(CASE WHEN result = 'DRAW' THEN 1 ELSE 0 END), 0) AS draws
               FROM scrim_logs`
            )
            .get()
    ) as { total: number; wins: number; losses: number; draws: number };

    const latest = (
      game
        ? this.db
            .prepare('SELECT mvp, map_name FROM scrim_logs WHERE game = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
            .get(game)
        : this.db
            .prepare('SELECT mvp, map_name FROM scrim_logs ORDER BY created_at DESC, rowid DESC LIMIT 1')
            .get()
    ) as { mvp: string; map_name: string } | undefined;

    const total = Number(agg?.total ?? 0);
    const wins = Number(agg?.wins ?? 0);
    const losses = Number(agg?.losses ?? 0);
    const draws = Number(agg?.draws ?? 0);
    const decided = wins + losses;
    const winRate = decided > 0 ? Math.round((wins / decided) * 100) : 0;

    return {
      total,
      wins,
      losses,
      draws,
      decided,
      winRate,
      latestMvp: latest ? String(latest.mvp) : null,
      latestMapName: latest ? String(latest.map_name) : null,
      truncated: total > 50,
    };
  }

  public addScrimLog(input: {
    game: GameTitle;
    opponent: string;
    mapName: string;
    scoreUs: number;
    scoreThem: number;
    mvp: string;
    keyMistake: string;
    nextScrimDrill: string;
    coachAuthor?: string;
  }): ScrimLog {
    const id = `scrim-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const scoreUs = Math.round(input.scoreUs);
    const scoreThem = Math.round(input.scoreThem);
    if (scoreUs < 0 || scoreUs > 30 || scoreThem < 0 || scoreThem > 30) {
      throw new Error('Scrim scores must be between 0 and 30.');
    }
    if (scoreUs === 0 && scoreThem === 0) {
      throw new Error('Empty 0-0 scrim scorecards are not allowed.');
    }
    if (scoreUs === 30 && scoreThem === 30) {
      throw new Error('Invalid 30-30 tie scrim score.');
    }

    const opponent = input.opponent.trim();
    const mapName = input.mapName.trim();
    const mvp = input.mvp.trim();
    const keyMistake = input.keyMistake.trim();
    const nextScrimDrill = input.nextScrimDrill.trim();
    const coachAuthor = input.coachAuthor?.trim() || 'Coach_Tarun';

    const validMaps = GAME_MAP_POOLS[input.game];
    if (!validMaps.includes(mapName)) {
      throw new Error(`Map "${mapName}" is not valid for ${input.game}. Allowed: ${validMaps.join(', ')}.`);
    }

    const result: 'WIN' | 'LOSS' | 'DRAW' = scoreUs > scoreThem ? 'WIN' : scoreUs < scoreThem ? 'LOSS' : 'DRAW';

    this.db
      .prepare(
        `INSERT INTO scrim_logs (id, game, opponent, map_name, score_us, score_them, result, mvp, key_mistake, next_scrim_drill, coach_author, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.game,
        opponent,
        mapName,
        scoreUs,
        scoreThem,
        result,
        mvp,
        keyMistake,
        nextScrimDrill,
        coachAuthor,
        now
      );

    return {
      id,
      game: input.game,
      opponent,
      mapName,
      scoreUs,
      scoreThem,
      result,
      mvp,
      keyMistake,
      nextScrimDrill,
      coachAuthor,
      createdAt: now,
    };
  }

  public deleteScrimLog(id: string): boolean {
    const info = this.db.prepare('DELETE FROM scrim_logs WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  public getOverview() {
    const playersCount = (this.db.prepare('SELECT COUNT(*) as c FROM players').get() as { c: number }).c;
    const tryouts = this.listTryouts();
    const blindLockedCount = tryouts.filter((t) => !t.isRevealed).length;
    const revealedCount = tryouts.filter((t) => t.isRevealed).length;
    const totalReviews = (this.db.prepare('SELECT COUNT(*) as c FROM tryout_reviews').get() as { c: number }).c;
    const pugsCount = (this.db.prepare('SELECT COUNT(*) as c FROM pug_matches').get() as { c: number }).c;
    const tournaments = this.listTournaments();
    const vetos = this.listVetoRooms();
    const notesCount = (this.db.prepare('SELECT COUNT(*) as c FROM coaching_notes').get() as { c: number }).c;
    const scrimLogsCount = (this.db.prepare('SELECT COUNT(*) as c FROM scrim_logs').get() as { c: number }).c;

    return {
      playersCount,
      tryoutsTotal: tryouts.length,
      blindLockedCount,
      revealedCount,
      totalReviews,
      pugsPlayed: pugsCount,
      activeTournaments: tournaments.filter((t) => t.status === 'ACTIVE').length,
      activeVetos: vetos.filter((v) => v.status === 'ACTIVE').length,
      coachingNotesCount: notesCount,
      scrimLogsCount,
      zeroPoliticsScore: '100%',
      topPlayersByGame: {
        OW2: this.getLadder('OW2').slice(0, 3),
        Valorant: this.getLadder('Valorant').slice(0, 3),
        'Marvel Rivals': this.getLadder('Marvel Rivals').slice(0, 3),
      },
    };
  }
}
