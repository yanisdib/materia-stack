# Coverage checklists

Pick the checklist for the idea's type, and combine checklists when the idea spans more than one. Each line is a dimension that needs at least one `DECIDED` decision in the map. Add dimensions specific to the idea. Drop a dimension only when the user explicitly says it does not apply, and record that as a decision.

## Software product

- **Problem and users**: target users, the problem solved, the success metric.
- **Scope**: what v1 includes, what is explicitly out.
- **Client**: platforms, language and framework, UI approach, offline behavior.
- **Server**: language and framework, API style, runtime and hosting, background jobs. Needed whenever there is a client, even if the answer is "no server".
- **Data**: database and storage, schema ownership, migrations, backups, retention.
- **Identity**: authentication, accounts, roles and permissions.
- **Integrations**: third-party APIs, AI models and providers with fallbacks, payments.
- **Security and privacy**: personal data handled, threats, secrets, applicable regulation, such as GDPR or COPPA.
- **Quality**: testing strategy, CI, release checks.
- **Operations**: environments, deployment, monitoring and logging, incident response.
- **Accessibility and language**: accessibility target, supported languages.
- **Cost and business**: budget, unit cost, business model, pricing.
- **Delivery**: who builds it, timeline, milestones, the first spike.

## Business or service

- **Customer**: segment, problem, willingness to pay.
- **Offer**: what is sold, what is out.
- **Market**: size, competitors, positioning.
- **Channels**: acquisition, sales, retention.
- **Operations**: how it is delivered, suppliers, tools.
- **Money**: pricing, costs, funding, break-even.
- **Legal**: entity, contracts, licences, regulation, liability.
- **Team**: roles, hiring, who decides what.
- **Milestones**: first test, launch, the metric that says stop or continue.

## Research, content, or learning project

- **Question or goal**: what it answers, for whom.
- **Scope**: what is in and out.
- **Sources and methods**: where facts come from, how they are checked.
- **Format**: medium, length, structure.
- **Audience**: level, prior knowledge, accessibility.
- **Distribution**: where it is published, how it reaches readers.
- **Review**: who checks it, against what.
- **Schedule**: milestones and deadline.

## Plan or process change

- **Goal**: the outcome and how it is measured.
- **Current state**: what happens today, and what breaks.
- **People**: who is affected, who owns each step.
- **Steps**: the new process from trigger to done, including failure paths.
- **Tools**: what each step uses.
- **Rollout**: pilot, migration, rollback.
- **Risks**: what could go wrong, and the response.
