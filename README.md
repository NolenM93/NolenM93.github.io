# Nolen Millington

Personal developer portfolio.

Live URL: [https://nolen-millington-portfolio.vercel.app](https://nolen-millington-portfolio.vercel.app)

The old GitHub Pages address, [https://nolenm93.github.io](https://nolenm93.github.io), forwards visitors to the same path on the Vercel site.

This is a **user site** (`NolenM93.github.io`). Files in the root of `main` are the site. There is no `/docs` folder and no Jekyll build (see `.nojekyll`).

## Local

```bash
python3 -m http.server 4173
```

Open http://localhost:4173

## Content sources

Project write-ups and sample sites live in this repository (`projects/`, `demos/`, `homeschool-ai-scheduler`, `founder.html`) and draw on other public repositories under [NolenM93](https://github.com/NolenM93).

Freelance work is shown on this site. The contact email is nolenmillington9@gmail.com.

The Annie's List Florida Keys client story lives at [`/case-studies/annies-list-florida-keys/`](https://nolen-millington-portfolio.vercel.app/case-studies/annies-list-florida-keys/).

The site uses separate pages for About, Process, Client Stories, Projects, Reviews, and Contact. Old homepage links such as `/#reviews` forward to the matching page. Old `/pricing/` and `/#pricing` links go to `/contact/`.

## Client reviews

The Reviews page at [`/reviews/`](https://nolen-millington-portfolio.vercel.app/reviews/) shows approved client notes and a Leave a review form. The site is static, so every visitor submission is stored as pending and stays off the public page until it is approved.

1. Create a free Supabase project.
2. In the SQL editor, run [`supabase/reviews.sql`](supabase/reviews.sql). That creates the `reviews` table with `approved` defaulting to `false`, plus row level security: anonymous visitors may insert a pending review and may read only rows where `approved = true`.
3. In [`assets/js/reviews-config.js`](assets/js/reviews-config.js), set the project URL and the public publishable key. Never put the service role key in this repository or on the website.
4. If those values are missing, the Reviews section shows an empty state and the form explains that submissions are not connected yet. The public list only shows approved rows from Supabase.

### How reviews get approved

1. Open the Supabase project.
2. Go to Table Editor and open the `reviews` table.
3. Read the pending row. Confirm the name, business, rating, and review text.
4. If the review should appear on the site, set `approved` to `true` and save.
5. If it should stay hidden, leave `approved` as `false`, or delete the row.

The public page only requests rows where `approved = true`. A visitor cannot approve their own review from the website.

The NetSuite SuiteScript project is a portfolio demo. It is not a live NetSuite deployment.

## GitHub Pages

If the site 404s after this branch is merged to `main`, enable Pages in the repository settings:

1. Settings → Pages
2. Source: Deploy from a branch
3. Branch: `main`
4. Folder: `/ (root)`
