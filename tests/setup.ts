Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'error',
  DATABASE_URL: 'postgresql://albumforge:albumforge@127.0.0.1:1/albumforge',
  STORAGE_LOCAL_ROOT: './data/test-storage',
  FILESYSTEM_ROOTS: '[]',
});
