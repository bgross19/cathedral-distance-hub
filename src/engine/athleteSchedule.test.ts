import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import type { Athlete, Season, Workout, WorkoutLog } from '../types/domain';
import {
  buildAthleteMonthSummary,
  computeWeekSummaryStats,
  pickInitialSelectedDate,
} from './athleteSchedule';
import { buildMonthlyPlanModel } from './monthlyPlan';

const vdot45 = VDOT_TABLE.find((v) => v.vdot === 45) ?? VDOT_TABLE[0];

const sampleAdultAthlete: Athlete = {
  id: 'ATH-ADULT-1',
  programId: 'demo-adult-coach',
  firstName: 'Alex',
  lastName: 'Mercer',
  displayName: 'Alex Mercer',
  aliases: [],
  gradYear: null,
  gender: 'M',
  trainingGroup: 'Marathon',
  postseasonGroup: null,
  manualVdot: 45,
  isActive: true,
};

function makeWorkout(overrides: Partial<Workout>): Workout {
  return {
    id: `W-${overrides.workoutDate ?? '2026-12-14'}`,
    seasonId: 'season-1',
    weekNum: 1,
    phase: 'In-Season',
    practiceTime: '3:30 PM',
    location: 'Track',
    workoutDate: '2026-12-14',
    workoutCategory: 'Easy / Base Run',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    stridesRx: '',
    routines: [],
    groupPrescriptions: {
      Blue: { title: '6 mi Easy', details: '' },
      Individual: { title: '6 mi Easy', details: '', structured: { miles: 6 } },
    },
    structuredSteps: [],
    customAthletePaces: {},
    isOyo: true,
    coachNotes: '',
    ...overrides,
  };
}

function makeLog(overrides: Partial<WorkoutLog>): WorkoutLog {
  return {
    id: `LOG-${overrides.logDate ?? '2026-12-14'}`,
    athleteId: sampleAdultAthlete.id,
    seasonId: 'season-1',
    logDate: '2026-12-14',
    workoutId: null,
    trainingGroup: 'Marathon',
    completionStatus: 'Completed',
    actualMinutes: 48,
    actualMiles: 6,
    rpe: 5,
    feelRating: 4,
    splitsHit: '',
    injuryFlag: 'None',
    injuryBodyParts: [],
    injuryAcknowledgedAt: null,
    injuryAcknowledgedBy: null,
    routinesCompleted: [],
    notes: '',
    source: 'manual',
    externalActivityId: null,
    checkInPending: false,
    updatedAt: '2026-12-14T14:00:00Z',
    ...overrides,
  };
}

describe('athleteSchedule helpers', () => {
  it('picks today when present, else next upcoming, else first workout', () => {
    const workouts = [
      makeWorkout({ workoutDate: '2026-12-14' }),
      makeWorkout({ workoutDate: '2026-12-15' }),
      makeWorkout({ workoutDate: '2026-12-16' }),
    ];

    expect(pickInitialSelectedDate(workouts, '2026-12-15')).toBe('2026-12-15');
    expect(pickInitialSelectedDate(workouts, '2026-12-10')).toBe('2026-12-14');
    expect(pickInitialSelectedDate(workouts, '2026-12-25')).toBe('2026-12-14');
    expect(pickInitialSelectedDate([], '2026-12-15')).toBeNull();
  });

  it('computes weekly planned vs logged volume and key sessions in adult & HS modes', () => {
    const workouts = [
      makeWorkout({
        id: 'W1',
        athleteId: sampleAdultAthlete.id,
        workoutDate: '2026-12-14',
        workoutCategory: 'Easy / Base Run',
        groupPrescriptions: {
          Individual: { title: '6 mi Easy', details: '', structured: { miles: 6 } },
        },
      }),
      makeWorkout({
        id: 'W2',
        athleteId: sampleAdultAthlete.id,
        workoutDate: '2026-12-16',
        workoutCategory: 'Tempo',
        primaryPaceZone: 'Tempo_30',
        groupPrescriptions: {
          Individual: { title: '8 mi w/ 4 mi Tempo', details: '', structured: { warmupMin: 15, mainValue: 4, mainUnit: 'mi', cooldownMin: 10 } },
        },
      }),
      makeWorkout({
        id: 'W3',
        athleteId: sampleAdultAthlete.id,
        workoutDate: '2026-12-18',
        workoutCategory: 'Off',
        groupPrescriptions: {
          Individual: { title: 'Rest Day', details: '' },
        },
      }),
    ];

    const logsByDate = new Map<string, WorkoutLog>([
      ['2026-12-14', makeLog({ logDate: '2026-12-14', actualMiles: 6.2, actualMinutes: 50, completionStatus: 'Completed' })],
      ['2026-12-17', makeLog({ logDate: '2026-12-17', actualMiles: 3.1, actualMinutes: 26, completionStatus: 'OYO Completed' })],
      ['2026-12-18', makeLog({ logDate: '2026-12-18', actualMiles: 0, actualMinutes: 0, completionStatus: 'Missed' })],
    ]);

    const adultStats = computeWeekSummaryStats({
      weekWorkouts: workouts,
      logsByDate,
      selectedGroup: 'Marathon',
      isCompPhase: false,
      isAdultMode: true,
      trainingBands: DEFAULT_TRAINING_BANDS,
      vdotEntry: vdot45,
    });

    expect(adultStats.plannedSessions).toBe(2);
    expect(adultStats.keySessions).toBe(1);
    expect(adultStats.completedSessions).toBe(2);
    expect(adultStats.loggedMiles).toBe(9.3);
    expect(adultStats.loggedMinutes).toBe(76);
    expect(adultStats.plannedMiles).toBeGreaterThan(10);
    expect(adultStats.completionPct).toBe(100);

    const hsWorkouts = [
      makeWorkout({
        workoutDate: '2026-12-14',
        workoutCategory: 'Long Run',
        groupPrescriptions: {
          Blue: { title: '10 mi Long Run', details: 'Negative split' },
        },
      }),
    ];
    const hsStats = computeWeekSummaryStats({
      weekWorkouts: hsWorkouts,
      logsByDate: new Map(),
      selectedGroup: 'Blue',
      isCompPhase: false,
      isAdultMode: false,
      trainingBands: DEFAULT_TRAINING_BANDS,
      vdotEntry: vdot45,
    });
    expect(hsStats.plannedMiles).toBe(10);
    expect(hsStats.keySessions).toBe(1);
    expect(hsStats.completedSessions).toBe(0);
  });

  it('aggregates logged miles per week row and in-month totals from MonthlyPlanModel', () => {
    const season: Season = {
      id: 'season-1',
      name: 'Winter Block',
      sport: 'XC',
      startDate: '2026-11-30',
      endDate: '2027-02-01',
      preseasonStart: '2026-11-30',
      inSeasonStart: '2026-12-07',
      compStartDate: '2027-01-01',
      postseasonStart: '2027-01-15',
      stateMeetDate: '2027-02-01',
      boysStateMeetDate: '2027-02-01',
      girlsStateMeetDate: '2027-02-01',
      finishDate: '2027-02-01',
      isActive: true,
    };

    const workouts = [
      makeWorkout({
        id: 'W-DEC1',
        athleteId: sampleAdultAthlete.id,
        workoutDate: '2026-12-01',
        workoutCategory: 'Easy / Base Run',
        groupPrescriptions: { Individual: { title: '5 mi Easy', details: '' } },
      }),
      makeWorkout({
        id: 'W-DEC3',
        athleteId: sampleAdultAthlete.id,
        workoutDate: '2026-12-03',
        workoutCategory: 'Long Run',
        groupPrescriptions: { Individual: { title: '10 mi Long Run', details: '' } },
      }),
    ];

    const model = buildMonthlyPlanModel({
      year: 2026,
      monthIndex0: 11,
      season,
      workouts,
      events: [],
      todayIso: '2026-12-12',
      vdotTable: VDOT_TABLE,
      athletes: [sampleAdultAthlete],
      results: [],
      coachingMode: 'adult',
      selectedAthleteId: sampleAdultAthlete.id,
    });

    const logsByDate = new Map<string, WorkoutLog>([
      ['2026-11-30', makeLog({ logDate: '2026-11-30', actualMiles: 4, actualMinutes: 35 })],
      ['2026-12-01', makeLog({ logDate: '2026-12-01', actualMiles: 5.5, actualMinutes: 44 })],
      ['2026-12-03', makeLog({ logDate: '2026-12-03', actualMiles: 10.2, actualMinutes: 85 })],
    ]);

    const summary = buildAthleteMonthSummary(model, logsByDate);
    expect(summary.loggedMilesInMonth).toBe(15.7);
    expect(summary.loggedMinutesInMonth).toBe(129);
    expect(summary.completedRunsInMonth).toBe(2);
    expect(summary.plannedMilesInMonth).toBe(15);
    expect(summary.weekLoggedByMonday['2026-11-30']).toEqual({
      miles: 19.7,
      minutes: 164,
      completedCount: 3,
    });
  });
});
