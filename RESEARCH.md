# SLN Agro — Farm to Market

A private pre-launch manufacturer website: consumer catalogue, non-binding retail order requests, B2B quotations, supply offers (cane, packaging, equipment and services), contact form and owner-only request management with purchase record creation and CSV export.

## Verified requirements / research (20 December 2026)

- BigBasket consumer jaggery listing: pack variants, prices, product information, storage and food-label details. https://www.bigbasket.com/pd/40186969/bb-royal-organic-jaggery-powder-1-kg-jar/
- Kolhu Foods B2B: quantity, packaging, recurring supply and technical specification discussions. https://kolhufoodsgroup.com/jaggery-powder
- FreshAxis manufacturer supply: bulk formats, pack weights, testing, batch references and commercial terms. https://www.freshaxisglobal.com/domestic/food-manufacturers
- IndiaMART seller listing: minimum order quantities, packaging, latest-price enquiries, and product form. https://www.indiamart.com/samrudhihomefoods/jaggery-powder.html
- Botanika Bharat: custom/private label and export documentation enquiries. https://www.botanikabharat.com/jaggery-confectionery.php

The product range and indicative prices are example launch planning values, not verified SLN Agro offers. Images are AI-generated illustrations. No certifications, capacity, address or testimonials are fabricated.

## Operations
The first authenticated visitor of the owner-private Site who opens the Operations workspace is registered in D1 as the administrator. Subsequent admin API calls require the same Site-specific identity. **Keep the Site private until the owner has opened and verified the workspace and business details have been finalized.** If the site will be made publicly accessible before the owner has initialized it, replace this first-owner bootstrap with explicit owner provisioning first.

Requests are stored in D1, retail estimated prices are calculated server-side, and authorized admins can review, change status, add internal notes, create internal purchase records and export filtered results. This is not an ERP, payment processor, automatic purchase ordering system, or accounting system. The inbox loads the newest 2,000 records; add pagination before exceeding this scale. No online payments, automated email notifications, inventory allocation, invoicing or confirmed delivery integration are provided.

## Launch checklist
- Confirm business name, domain, trademark, contact, factory location, food licenses, product labels, price, availability, minimum quantity, capacity and test results.
- Add verified shipping, taxes, returns, privacy/retention and terms; implement payment integration if desired.
- Establish owner administration, staff access, audit trail, retention/deletion and backup requirements; review security before public release.
- Add stock, batch traceability, supplier purchase orders and dispatch/invoice integration to extend into full ERP.

## Build
`bash scripts/build.sh` embeds frontend files and imagery in the Worker. `node scripts/validate-artifact.mjs` validates the module. `node scripts/test.mjs` tests the worker against an isolated in-memory SQLite adapter (no live customer records). Deploy with the Sites hosting workflow.
