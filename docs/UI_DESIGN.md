# UI Design

## Product feel

Enterprise SaaS operations platform — **not** a generic AI chat skin.

## Theme

- Light theme default (`src/app/globals.css`)
- Neutral surfaces, restrained **teal/blue** primary accent
- Moderate border radius (`--radius`), avoid excessive rounded cards
- Strong typography hierarchy (Geist sans)
- Accessible contrast for text and interactive states

## Major sections (console)

| Section | Route | Phase 1 |
|---------|-------|---------|
| Overview | `/overview` | Shell + placeholders |
| AI Service Desk | `/service-desk` | Coming soon panel |
| Mission Control | `/mission-control` | Coming soon |
| Dispatch Board | `/dispatch` | Coming soon |
| Recovery Center | `/recovery` | Coming soon |
| Approval Center | `/approvals` | Coming soon |
| Business Impact | `/impact` | Coming soon |
| How It Works | `/how-it-works` | Static copy |
| Marketing home | `/` | Implemented |

## UX requirements (target)

- Clear loading, empty, success, and error states
- Responsive layout (sidebar collapses to sheet on mobile)
- Demo without mandatory signup
- Agent UI shows **steps and tool evidence**, not hidden reasoning

## Components

- Shadcn UI primitives under `src/components/ui/`
- Layout shell: `AppShell`, `AppSidebar`, `AppHeader`