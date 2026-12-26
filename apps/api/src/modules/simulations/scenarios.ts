import type { EvidenceType, IncidentSeverity, Prisma } from '../../generated/prisma/client';

export const scenarios = ['DEPLOYMENT_REGRESSION', 'POOL_EXHAUSTION', 'CI_FAILURE'] as const;
export type Scenario = (typeof scenarios)[number];

interface Observation {
  type: EvidenceType;
  title: string;
  content: string;
  metadata: Prisma.InputJsonObject;
  observedAt: Date;
}

interface Simulation {
  title: string;
  description: string;
  severity: IncidentSeverity;
  observations: Observation[];
}

export function simulate(scenario: Scenario, detectedAt: Date): Simulation {
  // Anchor every observation to the same instant so a retry reproduces the timeline.
  function observe(
    secondsBefore: number,
    type: EvidenceType,
    title: string,
    content: string,
    metadata: Prisma.InputJsonObject,
  ): Observation {
    const observedAt = new Date(detectedAt.getTime() - secondsBefore * 1000);
    return { type, title, content, metadata, observedAt };
  }

  switch (scenario) {
    case 'DEPLOYMENT_REGRESSION':
      return {
        title: '[Simulated] Checkout errors after a release',
        description: 'Several customers received HTTP 500 while requesting a checkout total.',
        severity: 'SEV2',
        observations: [
          observe(
            480,
            'METRIC',
            'Checkout baseline',
            'One of 500 requests returned a 5xx in one minute.',
            {
              metric: 'http_5xx_percent',
              value: 0.2,
            },
          ),
          observe(
            240,
            'DEPLOYMENT',
            'Checkout release',
            'The new pricing revision reached all checkout replicas.',
            {
              sha: 'ac85b302f904663d19b84b33f135ea52d944704e',
            },
          ),
          observe(
            90,
            'LOG',
            'Total calculation failed',
            'Checkout returned HTTP 500 while reading a missing tax rate.',
            {
              code: 'HTTP_500',
            },
          ),
          observe(
            60,
            'METRIC',
            'Checkout error rate',
            '90 of 500 requests returned a 5xx in one minute.',
            {
              metric: 'http_5xx_percent',
              value: 18,
            },
          ),
        ],
      };
    case 'POOL_EXHAUSTION':
      return {
        title: '[Simulated] Orders waiting for database connections',
        description: 'The order service timed out while acquiring database connections.',
        severity: 'SEV2',
        observations: [
          observe(480, 'METRIC', 'Pool baseline', '16 of 40 connections were in use.', {
            metric: 'db_pool_utilization_percent',
            value: 40,
          }),
          observe(
            240,
            'CONFIGURATION',
            'Smaller connection pool',
            'The order service lowered its pool limit from 40 to 10.',
            {
              key: 'db_pool_size',
              before: 40,
              after: 10,
            },
          ),
          observe(90, 'METRIC', 'Pool at capacity', 'All 10 connections were in use.', {
            metric: 'db_pool_utilization_percent',
            value: 100,
          }),
          observe(
            60,
            'LOG',
            'Connection wait expired',
            'An order request waited two seconds for a free connection and timed out.',
            {
              code: 'DB_POOL_TIMEOUT',
            },
          ),
        ],
      };
    case 'CI_FAILURE': {
      const sha = 'e87a1c5b0517ba8facb61d924d7b89d51aa93134';
      const failure = { sha, pipelineId: '804', status: 'failed' };
      return {
        title: '[Simulated] Order API pipeline failed',
        description: 'A contract test failed before the release stage could start.',
        severity: 'SEV3',
        observations: [
          observe(
            300,
            'COMMIT',
            'Order ID serialization',
            'The order API began returning order IDs as strings.',
            { sha },
          ),
          observe(
            90,
            'PIPELINE',
            'Contract job failed',
            'Job 921 expected a numeric order ID and received a string.',
            {
              ...failure,
              jobId: '921',
            },
          ),
          observe(
            60,
            'PIPELINE',
            'Pipeline failed',
            'Pipeline 804 stopped at the test stage.',
            failure,
          ),
        ],
      };
    }
  }
}
