# Risk Context

This folder evaluates credit deterioration signals against known exposures and decides when supervisory alerts should be created.

## Local Rules

- Risk scoring must stay explainable and grounded in stored exposure and sector data.
- Favor conservative, auditable calculations over opaque heuristics.
- Append supporting news signals to borrower memory even when the score does not cross the alert threshold.
- Alerts should summarize the borrower, bank, trigger article, and exposure context clearly enough for human review.

## Output Expectations

- Risk scores should remain bounded and reproducible from the same inputs.
- Alert generation must be deterministic for the same graph state and article metadata.