# Contributing to RescueBoard

Thank you for helping small pharmacies waste less stock.

## Ground rules

1. Synthetic data only. Never commit real pharmacy stock, client data, credentials, or API keys.
2. No medical advice. No compliance claims.
3. Honest metrics only. Expected impact must be labelled not yet measured.
4. Keep the demo runnable with no accounts and no build step.
5. No em dashes or long dashes in UI or docs. Use periods or colons.

## Run and test

```bash
python3 -m http.server 8000
node tests/logic.test.js
```

Open `http://localhost:8000` and test on a narrow phone width as well as desktop.

## Good first contributions

Pick from `docs/ISSUES.md`. Documentation, sample data, wording, accessibility, and test cases are real contributions. You do not need to be a senior developer.

## Pull request checklist

1. Logic tests pass.
2. Demo still loads offline after first visit.
3. Expired batches still cannot return to saleable states.
4. Money labels stay honest: requested is not recovered, disposed is not saved money.
5. Screenshots are included for visible UI changes.
