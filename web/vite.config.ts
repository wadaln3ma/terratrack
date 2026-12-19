import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    // During `npm run dev`, the API and the live stream come from the .NET server.
    proxy: {
      '/api': 'http://localhost:8080',
      '/hubs': { target: 'http://localhost:8080', ws: true },
    },
    fs: { allow: ['..'] }, // the demo reads ../src/TerraTrack.Api/appsettings.json
  },
});
