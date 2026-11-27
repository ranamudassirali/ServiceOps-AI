# Product Requirements (PRD)

## Problem

Small and mid-sized field service businesses lose revenue and staff time due to missed inquiries, manual scheduling, poor technician assignment, slow quotes, and unexpected schedule disruptions.

## Solution

**ServiceOps AI** — a team of specialized agents that understand requests, plan operations, call business tools, validate each other, execute approved actions, and recover disrupted schedules. Not a generic chatbot.

## Target users

- HVAC SMB owners and dispatchers (US), expandable to other trades.

## Core workflows

### Workflow A — Autonomous Service Booking

Customer request → Planner → Intake → Triage → Business tools → Scheduling/quotation → Supervisor → Customer confirmation → DB booking → Confirmation.

### Workflow B — Autonomous Service Recovery (signature)

Technician unavailable → Impact analysis → Recovery planning → Alternatives → Supervisor → Human approval → Schedule updates → Notification records.

Both workflows must share agents and tools where practical.

## MVP scope for hackathon

1. End-to-end **booking** demo with visible agent steps and tool logs.
2. End-to-end **recovery** demo with human approval and schedule updates.
3. Judges can use the product without mandatory signup (isolated demo sessions).
4. Public GitHub repo + public Vercel deployment.

## Non-goals (Phase 1)

Auth, payments, voice, CRM integrations, production multi-tenancy.

## Success metrics (judging)

- Multi-agent orchestration completeness
- Technical execution quality
- Creativity (especially recovery)
- Business value for SMB field service
- Polished live presentation

## Phase 1 delivered

Foundation only: stack, landing, console shell, docs, env templates — **no live agents or database yet**.