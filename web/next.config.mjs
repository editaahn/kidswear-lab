export default {
  devIndicators: false,
  outputFileTracingIncludes: { "/share-image/**": ["./public/fonts/KkomaDisplay.ttf", "./public/kkomafit-transparent.svg", "./public/pastel-puffer.png"] },
  serverExternalPackages:["web-push"],
  htmlLimitedBots: /.*/,
  experimental: { cpus: 2 },
};
