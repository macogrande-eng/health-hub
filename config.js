// Public settings only. The GitHub token is never in code: each device keeps its own (setup link).
const CFG = { owner: 'macogrande-eng', repo: 'health-assistant', branch: 'main', tz: 'America/Phoenix' };
// Appointments found in a document are added there, so they reach the calendar (and come back here by sync).
const LIFE_HUB = 'https://macogrande-eng.github.io/life-hub/';
const FILES = {
  food: 'data/food-log.csv', labs: 'data/labs.csv', vitals: 'data/vitals.csv', workouts: 'data/workouts.csv', sets: 'data/workout-sets.csv',
  appts: 'data/appointments.csv', items: 'data/open-items.csv', meds: 'data/meds.csv', profile: 'data/profile.csv',
  imaging: 'data/imaging.csv', visits: 'data/visits.csv', saved: 'data/saved-foods.csv', water: 'data/water-log.csv',
};
const OPTIONAL = ['imaging', 'visits', 'saved', 'water']; // a missing optional file loads as empty instead of stopping the app
const JSONS = { targets: 'config/targets.json', rules: 'config/thresholds.json', app: 'config/app.json' };
