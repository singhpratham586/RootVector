import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';

function unverified() {
  return new UnauthorizedException({
    code: 'INVALID_GITLAB_SIGNATURE',
    message: 'Webhook authentication failed',
  });
}

// GitLab 19.1+ Standard Webhooks. Signatures cover the original JSON bytes,
// including whitespace. The unsigned event header cannot authorize a delivery.
export function verifyDelivery(headers: IncomingHttpHeaders, body: Buffer, token: string) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (
    typeof id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    typeof signatures !== 'string' ||
    signatures.length > 2048 ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300
  )
    throw unverified();

  const key = Buffer.from(token.slice('whsec_'.length), 'base64');
  const expected = createHmac('sha256', key)
    .update(id + '.' + timestamp + '.')
    .update(body)
    .digest();
  const valid = signatures.split(' ').some((signature) => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
    const actual = Buffer.from(signature.slice(3), 'base64');
    return actual.length === expected.length && timingSafeEqual(expected, actual);
  });
  if (!valid) throw unverified();
  return { deliveryId: id, signedAt: new Date(Number(timestamp) * 1000) };
}

const id = z.int().positive();
const text = (length: number) =>
  z
    .string()
    .min(1)
    .max(length)
    .regex(/^\P{Cc}+$/u);
const status = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const revision = { ref: text(1024), sha: z.string().regex(/^(?:[\da-f]{40}|[\da-f]{64})$/i) };
const pipeline = z.object({
  object_kind: z.literal('pipeline'),
  project: z.object({ id }),
  object_attributes: z.object({ id, status, ...revision }),
});
const job = z.object({
  object_kind: z.literal('build'),
  project_id: id,
  pipeline_id: id,
  build_id: id,
  build_name: text(255),
  build_stage: text(255),
  build_status: status,
  ...revision,
});

export function parseEvent(event: string | undefined, body: unknown) {
  const kind = z.object({ object_kind: z.string().min(1) }).safeParse(body);
  if (!kind.success || !event) throw new BadRequestException();
  if (kind.data.object_kind === 'pipeline' && event === 'Pipeline Hook') {
    const parsed = pipeline.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const { project, object_attributes: attributes } = parsed.data;
    return {
      kind: 'PIPELINE' as const,
      gitlabProjectId: project.id,
      pipelineId: attributes.id,
      status: attributes.status,
      ref: attributes.ref,
      sha: attributes.sha,
    };
  }
  if (kind.data.object_kind === 'build' && event === 'Job Hook') {
    const parsed = job.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const data = parsed.data;
    return {
      kind: 'JOB' as const,
      gitlabProjectId: data.project_id,
      pipelineId: data.pipeline_id,
      jobId: data.build_id,
      jobName: data.build_name,
      stage: data.build_stage,
      status: data.build_status,
      ref: data.ref,
      sha: data.sha,
    };
  }
  if (
    ['Pipeline Hook', 'Job Hook'].includes(event) ||
    ['pipeline', 'build'].includes(kind.data.object_kind)
  ) {
    throw new BadRequestException();
  }
  return null;
}
