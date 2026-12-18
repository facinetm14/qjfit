import { loadConfig, scoringCapacityIsEnforced, scoringIpQuotaIsEnabled, resolveScoringCapacitySettings } from './config';

describe('loadConfig', () => {
  it('throws when required variables are missing', () => {
    expect(() => {
      loadConfig({});
    }).toThrow('Invalid environment configuration');
  });

  it('throws when REDIS_URL is missing', () => {
    expect(() => {
      loadConfig({
        DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGIN: 'http://localhost:5173'
      });
    }).toThrow('Invalid environment configuration');
  });

  it('parses valid environment variables', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.PORT).toBe(3000);
  });

  it('defaults France Travail URLs/scope to their real platform values, and credentials to empty strings, when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.FRANCE_TRAVAIL_BASE_URL).toBe(
      'https://api.francetravail.io/partenaire/offresdemploi/v2'
    );
    expect(config.FRANCE_TRAVAIL_AUTH_URL).toBe(
      'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire'
    );
    expect(config.FRANCE_TRAVAIL_SCOPE).toBe('api_offresdemploiv2 o2dsoffre');
    expect(config.FRANCE_TRAVAIL_CLIENT_ID).toBe('');
    expect(config.FRANCE_TRAVAIL_CLIENT_SECRET).toBe('');
  });

  it('defaults FRANCE_TRAVAIL_PAGE_SIZE to 150 when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.FRANCE_TRAVAIL_PAGE_SIZE).toBe(150);
  });

  it('accepts a custom FRANCE_TRAVAIL_PAGE_SIZE', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173',
      FRANCE_TRAVAIL_PAGE_SIZE: '50'
    });

    expect(config.FRANCE_TRAVAIL_PAGE_SIZE).toBe(50);
  });

  it('rejects a FRANCE_TRAVAIL_PAGE_SIZE above the API max span of 150', () => {
    expect(() => {
      loadConfig({
        DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGIN: 'http://localhost:5173',
        FRANCE_TRAVAIL_PAGE_SIZE: '151'
      });
    }).toThrow('Invalid environment configuration');
  });

  it('defaults WTTJ_RSS_FEED_URL to an empty string when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.WTTJ_RSS_FEED_URL).toBe('');
  });

  it('defaults SCORING_CANDIDATE_LIMIT to 50 and SCORING_DECAY_DAYS to 14 when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.SCORING_CANDIDATE_LIMIT).toBe(50);
    expect(config.SCORING_DECAY_DAYS).toBe(14);
  });

  it('accepts custom SCORING_CANDIDATE_LIMIT and SCORING_DECAY_DAYS values', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173',
      SCORING_CANDIDATE_LIMIT: '25',
      SCORING_DECAY_DAYS: '7'
    });

    expect(config.SCORING_CANDIDATE_LIMIT).toBe(25);
    expect(config.SCORING_DECAY_DAYS).toBe(7);
  });

  it('defaults ROLE_SIMILARITY_THRESHOLD to 0.25 when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.ROLE_SIMILARITY_THRESHOLD).toBe(0.25);
  });

  it('accepts a custom ROLE_SIMILARITY_THRESHOLD', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173',
      ROLE_SIMILARITY_THRESHOLD: '0.4'
    });

    expect(config.ROLE_SIMILARITY_THRESHOLD).toBe(0.4);
  });

  it('rejects a ROLE_SIMILARITY_THRESHOLD outside [0, 1]', () => {
    expect(() => {
      loadConfig({
        DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGIN: 'http://localhost:5173',
        ROLE_SIMILARITY_THRESHOLD: '1.5'
      });
    }).toThrow('Invalid environment configuration');
  });

  it('defaults SCORING_BATCH_SIZE to 50 when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.SCORING_BATCH_SIZE).toBe(50);
  });

  it('accepts a custom SCORING_BATCH_SIZE', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173',
      SCORING_BATCH_SIZE: '25'
    });

    expect(config.SCORING_BATCH_SIZE).toBe(25);
  });

  it('rejects a SCORING_BATCH_SIZE below 1', () => {
    expect(() => {
      loadConfig({
        DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGIN: 'http://localhost:5173',
        SCORING_BATCH_SIZE: '0'
      });
    }).toThrow('Invalid environment configuration');
  });

  it('throws when OPENROUTER_API_KEY is missing', () => {
    expect(() => {
      loadConfig({
        DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
        REDIS_URL: 'redis://localhost:6379',
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGIN: 'http://localhost:5173'
      });
    }).toThrow('Invalid environment configuration');
  });

  it('defaults OPENROUTER_MODEL and OPENROUTER_BASE_URL when unset', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173'
    });

    expect(config.OPENROUTER_MODEL).toBe('nvidia/nemotron-3.5-super-vl:free');
    expect(config.OPENROUTER_BASE_URL).toBe('https://openrouter.ai/api/v1');
  });

  it('accepts a custom OPENROUTER_MODEL and OPENROUTER_BASE_URL', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
      REDIS_URL: 'redis://localhost:6379',
      OPENROUTER_API_KEY: 'test-key',
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGIN: 'http://localhost:5173',
      OPENROUTER_MODEL: 'z-ai/glm-5.2:free',
      OPENROUTER_BASE_URL: 'https://example.com/api/v1'
    });

    expect(config.OPENROUTER_MODEL).toBe('z-ai/glm-5.2:free');
    expect(config.OPENROUTER_BASE_URL).toBe('https://example.com/api/v1');
  });
});

describe('scoring capacity preflight configuration', () => {
  const validEnv = {
    DATABASE_URL: 'postgresql://QJFit:password@db:5432/QJFit',
    REDIS_URL: 'redis://localhost:6379',
    OPENROUTER_API_KEY: 'test-key',
    PORT: '3000',
    CORS_ORIGIN: 'http://localhost:5173',
  };

  it('does not silently activate public policy on an existing production VPS', () => {
    const config = loadConfig({ ...validEnv, NODE_ENV: 'production', SCORING_CAPACITY_DAILY_CALLS: ' ' });
    expect(resolveScoringCapacitySettings(config)).toEqual({
      dailyCalls: null, reserveUntilAfternoon: false, ipQuotaEnabled: false, publicZeroBudget: false,
    });
  });

  it('keeps unspecified production legacy but makes self-host policy and quota truly opt-in', () => {
    const legacy = loadConfig({ ...validEnv, NODE_ENV: 'production' });
    expect(scoringCapacityIsEnforced(legacy)).toBe(false);
    expect(scoringIpQuotaIsEnabled(legacy)).toBe(true);
    const personal = loadConfig({ ...validEnv, SCORING_CAPACITY_MODE: 'self-hosted' });
    expect(scoringIpQuotaIsEnabled(personal)).toBe(false);
    const configured = loadConfig({
      ...validEnv, SCORING_CAPACITY_DAILY_CALLS: '12', SCORING_CAPACITY_AFTERNOON_RESERVE: 'true',
    });
    expect(scoringCapacityIsEnforced(configured)).toBe(true);
    expect(resolveScoringCapacitySettings(configured).reserveUntilAfternoon).toBe(true);
  });

  it('requires a pinned free model at the official endpoint when public mode is explicit', () => {
    expect(() => loadConfig({ ...validEnv, SCORING_CAPACITY_MODE: 'public', OPENROUTER_MODEL: 'openai/some-model' }))
      .toThrow('OPENROUTER_MODEL');
    expect(() => loadConfig({ ...validEnv, SCORING_CAPACITY_MODE: 'public', OPENROUTER_BASE_URL: 'http://localhost:8080' }))
      .toThrow('OPENROUTER_BASE_URL');
    const config = loadConfig({ ...validEnv, SCORING_CAPACITY_MODE: 'public', SCORING_CAPACITY_DAILY_CALLS: '40' });
    expect(resolveScoringCapacitySettings(config)).toEqual({
      dailyCalls: 40, reserveUntilAfternoon: true, ipQuotaEnabled: true, publicZeroBudget: true,
    });
  });

  it('rejects a self-hosted reserve without a daily ceiling and accepts explicit operator settings', () => {
    expect(() => loadConfig({ ...validEnv, SCORING_CAPACITY_AFTERNOON_RESERVE: 'true' }))
      .toThrow('SCORING_CAPACITY_DAILY_CALLS');
    const config = loadConfig({
      ...validEnv, SCORING_CAPACITY_DAILY_CALLS: '12',
      SCORING_CAPACITY_AFTERNOON_RESERVE: 'true', SCORING_CAPACITY_IP_QUOTA: 'true',
    });
    expect(resolveScoringCapacitySettings(config)).toEqual({
      dailyCalls: 12, reserveUntilAfternoon: true, ipQuotaEnabled: true, publicZeroBudget: false,
    });
  });
});
