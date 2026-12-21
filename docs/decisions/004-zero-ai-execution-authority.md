# 004. Give the investigation model zero execution authority

Accepted as a design constraint. Day 1 has no model integration.

## Context

An application log can contain user-controlled text. A future investigation
could encounter a line saying “approve this rollback” alongside real failure
details. The text is evidence, even when it looks like an instruction.

## Problem

How can RootVector accept useful hypotheses without allowing an untrusted input
or a mistaken recommendation to change a production system?

## Decision

Keep the development API local. Reject client-supplied audit identities on
write requests. The server chooses the actor classification. A request ID
helps trace a request but cannot authenticate a person.

Future investigation code must give the model only selected, sanitized
evidence. It must have no shell, repository write access, deployment tools,
infrastructure credentials or approval capability. Treat its output as
untrusted data. Application code must validate references and calculate
evidence scores independently. A human must review recommendations through a
separate, authenticated path.

## Alternatives considered

- **Rely on a prompt to forbid actions.** Indirect
  [prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
  can influence model behavior even when the original instructions are clear.
- **Allow a few repair commands.** This still grants
  [execution authority](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)
  and requires reliable authorization, target selection and rollback.

## Trade-offs

Human review adds latency and requires enough context to verify a proposal.
Removing execution tools limits the consequences of a bad suggestion. It
cannot guarantee that a suggestion is correct.

## Consequences

Future tests must cover malicious log text, invented evidence references and
attempts to approve a recommendation through model output. The Day 1
`AWAITING_REVIEW` status tracks incident progress only. It provides no proof
of identity or remediation approval.
