# Run and verify

Regenerate the meetings Prisma client and apply the schema to your configured development MongoDB before starting a database-backed environment:

```sh
cd backend/services/meetings-service
npx prisma generate
npx prisma db push
```

At the project root, run the build and test commands for frontend, media-service, and meetings-service. With the complete stack running, verify both room roles in separate browsers, including audience publishing restrictions, live Q&A, camera effects, seeking in a recording, and reports for two runs of the same class. Use a representative load environment to validate webinar capacity.
