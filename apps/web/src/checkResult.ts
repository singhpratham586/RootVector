export type CheckResult = {
  source: 'GitHub Actions' | 'GitLab CI' | 'JUnit' | 'Jest' | 'Vitest' | 'Jest/Vitest';
  title: string;
  status: 'passed' | 'failed' | 'pending' | 'unknown';
  summary: string;
  failures: string[];
  url?: string;
  detail?: string;
};
