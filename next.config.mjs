/** @type {import('next').NextConfig} */
const next_config = {
  devIndicators: false,
  // ExcelJS를 서버에서 직접 불러와 unzipper의 선택 기능인 S3 모듈을 빌드 대상에서 제외한다.
  serverExternalPackages: ["exceljs"],
  // 시연 로그인 전에는 원래 주소를 유지하고, 외부 호스트를 거치지 않는 내부 경로로만 연결한다.
  async rewrites() {
    return {
      beforeFiles: [{
        source: "/:path*",
        has: [{ type: "header", key: "x-eyum-login-screen", value: "1" }],
        destination: "/login_management",
      }],
    };
  },
  // Proxy 기본 버퍼(10MB)로 HS 코드표 2개(각 20MB)와 multipart 헤더가 잘리지 않도록 한다.
  experimental: { proxyClientMaxBodySize: 41_000_000, serverActions: { bodySizeLimit: 11_000_000 } },
};

export default next_config;
