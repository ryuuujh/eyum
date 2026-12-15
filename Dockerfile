# 혜윰 수출도우미 배포 이미지 (A안: Next.js + 부속물품 HS 엔진 파이썬을 한 컨테이너에)
# 빌드: docker build --build-arg NEXT_PUBLIC_SUPABASE_URL=... --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=... -t eyum .
# 실행: docker run -p 3000:3000 --env-file 서버용.env eyum

# 1단계: 패키지 설치와 빌드
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_ 값은 빌드할 때 화면 코드에 박히므로 빌드 인자로 받는다 (공개 키만, 비밀 키는 넣지 말 것)
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_TELEMETRY_DISABLED=1
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" && test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
 && npm run build && npm prune --omit=dev && rm -rf .next/cache node_modules/@next/swc-linux-x64-musl

# 2단계: 실행 이미지
# 파이썬 공식 이미지 위에 1단계의 node 실행 파일만 옮겨 온다 (apt 설치 없이 파이썬·노드 둘 다 들어감)
FROM python:3.12-slim-bookworm AS run
WORKDIR /app
ENV NODE_ENV=production \
    EYUM_DEMO_USER_IDS="" \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    HS_REFRESH_PYTHON=python3 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUTF8=1

COPY --from=build /usr/local/bin/node /usr/local/bin/node
# HS 엔진의 DB 연결에는 psycopg, 코드표 갱신 작업자의 엑셀 읽기에는 openpyxl이 필요하다.
RUN pip install --no-cache-dir "psycopg[binary]==3.2.13" "openpyxl==3.1.5" \
 && useradd --create-home --uid 1001 app

COPY --from=build --chown=app:app /app/package.json ./package.json
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/.next ./.next
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/next.config.mjs ./next.config.mjs
# 서버가 실행 중에 직접 부르는 파이썬 스크립트 (next build가 자동으로 넣어 주지 않음)
COPY --from=build --chown=app:app /app/scripts ./scripts
# 엔진이 코드표를 한 번 꺼내 두는 폴더는 쓰기 가능해야 함
RUN mkdir -p scripts/hs_engine/.cache && chown -R app:app scripts/hs_engine/.cache

USER app
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
