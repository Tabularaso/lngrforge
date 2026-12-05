# LNGR-FORGE Model Forge MVP

Responsive website and browser based Modelsmith for individual digital 3D models and physical prints.

## Customer flow

1. Describe the idea and select digital, physical, or both.
2. Add optional details and locally preview reference images.
3. Review and correct the briefing.
4. Download or copy the briefing, then prepare an email to `hello@lngr-forge.de`.
5. Attach the briefing and any reference images in the customer's own email app and send manually.

The website does not store or upload the briefing or images and does not send an email. A request exists only after the customer sends the prepared email. Pricing, feasibility, and fulfillment are handled manually after review.

## Development

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run build
npm run start
```

The release preview is not ready for public customer acquisition until verified business details, complete legal pages, and the receiving email inbox are confirmed.
