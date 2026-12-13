# Hasani Digital Workspace V3.1

A full-width business application portal for Hasani Books. The homepage includes seven launcher cards, direct **same-tab** links, and a live Malaysia time display.

## Application links

- PO Tracker — https://hasani-po-tracker.pages.dev/
- School Purchase — https://hasani-school-purchase.pages.dev/
- Quotation — https://hbquo.pages.dev/
- Order System — https://hasani-orders.pages.dev/
- Uniform Tracker — https://hbuni.pages.dev/
- Company Asset System — https://hbasets.pages.dev/
- Fleet Care — https://hbfleet.pages.dev/

## Required image assets

The portal source references these 9 locally bundled images, which are **not yet in this GitHub repository**:

```
assets/background.webp
assets/logo.webp
assets/app0.webp
assets/app1.webp
assets/app2.webp
assets/app3.webp
assets/app4.webp
assets/app5.webp
assets/app6.webp
```

To complete the deployment, unzip **Hasani-Digital-Workspace-V3.1-Fullscreen.zip** from the ChatGPT conversation and upload the entire `assets/` folder to the repository root. You can do this using GitHub's **Add file → Upload files** interface, or push the unzipped project with git. The existing `index.html` is already committed.

The `index.html` entrypoint works on static hosting (including Cloudflare Pages); there is no build step. Configure a Pages project pointing to this repository and publish the repository root.

## Login navigation

Application launch links open in the **same tab**, as requested. Opening the dashboard in a separate tab *only after login* requires changes to each individual application's authentication/redirect logic and is not implemented by this portal.
