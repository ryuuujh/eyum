/** @type {import('next').NextConfig} */
const next_config = {
  devIndicators: false,
  // ExcelJS를 서버에서 직접 불러와 unzipper의 선택 기능인 S3 모듈을 빌드 대상에서 제외한다.
  serverExternalPackages: ["exceljs"],
  experimental: { serverActions: { bodySizeLimit: 11_000_000 } },
};

export default next_config;
