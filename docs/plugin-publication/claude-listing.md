# Claude connector listing

Text for the MCP connector form at
[claude.ai/directory/manage](https://claude.ai/directory/manage). Submit only
after the final name, domain and sign-in are live. Claude makes the listing's
slug permanent once published.

## Listing

- **Name:** Calorie Counter (may change)
- **One-liner:** Log meals and home cooking, and follow calorie and macro goals
  for everyone in your household.
- **Description:** Tell Claude what you ate. Calorie Counter finds your saved
  foods, past meals and home-cooked batches, then shows a preview of the
  calories and macros and what is left of your daily goal. Save it from the card
  or ask Claude to. Record a batch once and log each person's portion from it.
  You can also correct meals, save meal templates, record body weight and change
  daily goals. Estimates are labelled and always need your approval. Calorie
  Counter gives estimates, not medical advice.
- **Links:** `/support` (documentation and support), `/privacy` and `/terms` on
  the final domain
- **Icon:** [`icon.png`](../../plugins/calorie-counter/assets/icon.png)
- **Setup:** A free Calorie Counter account. Accept the privacy notice and add a
  person under People & goals before connecting.
- **Access:** Reads and writes. Every tool has a title and read-only or
  destructive hints.
- **Sign-in:** OAuth with dynamic client registration and PKCE (S256). There is
  no client secret.
- **Data:** Handles personal health data: **yes**. Sponsored content: **no**.

## Example prompts

1. "Preview 300 g of my chili and 50 g of sourdough bread for lunch."
2. "Estimate a small bowl of homemade rice pudding. Show me your assumptions
   before I save it."
3. "Preview 300 g of baked pumpkin, 60 g of feta and 10 g of olive oil for
   dinner. I'll save it from the card."
4. "How many calories do I have left today?"

## Screenshots

These show the real meal card with synthetic data, cropped to the card and
1040px wide. Claude accepts three to five PNGs at least 1000px wide, each with
its prompt. Retake them if the card changes.

| Prompt | Screenshot                                             |
| ------ | ------------------------------------------------------ |
| 1      | [`1-lunch.png`](claude-screenshots/1-lunch.png)        |
| 2      | [`2-estimate.png`](claude-screenshots/2-estimate.png)  |
| 3      | [`3-saved.png`](claude-screenshots/3-saved.png), saved |
