# Acme Engineering & HR — Incident Response SLA

## Severity Levels

- **SEV-1 (Critical):** Complete production outage or active security breach. Initial response SLA is **15 minutes**, with status updates every 30 minutes until resolved.
- **SEV-2 (High):** Major feature degradation affecting multiple workspaces. Initial response SLA is **1 hour**.
- **SEV-3 (Normal):** Minor bug or single-user issue with a documented workaround. Initial response SLA is **1 business day**.

## Escalation Procedure

For **SEV-1** incidents, the on-call engineer must page the **Incident Commander** via PagerDuty and open a dedicated `#inc-sev1` war-room channel. Post-incident reviews are due within **48 hours** of resolution.
