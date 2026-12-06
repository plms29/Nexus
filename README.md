This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Demo seed

`npm run seed:12-22` and `npm run seed:12-22 -- --preview` require `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. `npm run seed:12-22 -- --dry-run` is offline and needs no credentials.

For the November–December 12/22 scenario, apply `20261203120000_seed_november_12_22.sql`, put the private calibration export in `scripts/data/kclass-1222-november.local.json`, and run `npm run seed:november`. The checked-in fixture is synthetic and used by `check:seed`. The script reads the 12 original TeX files from Downloads or `NEXUS_ASSIGNMENT_DIR` and renders PDFs with Tectonic. Use `--dry-run` to check the file inputs or `--upload-files` to update only the original files and PDFs in Storage. Set `NEXUS_ASSIGNMENT_PDF_DIR` to upload a pre-rendered set.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
