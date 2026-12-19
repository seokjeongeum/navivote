FROM node:24-alpine

WORKDIR /app

# Create a minimal workspace manifest scoped to the API + consensus package
# so Docker does not pull Expo/React Native or Vite dependencies.
COPY tsconfig.base.json ./
COPY packages/consensus ./packages/consensus
COPY apps/api ./apps/api

RUN node -e "const fs=require('fs');fs.writeFileSync('package.json',JSON.stringify({name:'navivote-api-runtime',private:true,workspaces:['packages/consensus','apps/api']},null,2))" \
 && npm install --omit=dev --no-audit --no-fund

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787

EXPOSE 8787

CMD ["npm", "--workspace=apps/api", "run", "start"]
