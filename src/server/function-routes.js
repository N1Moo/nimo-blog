export const FUNCTION_ROUTES = [
  {
    route: "douban",
    handlerModule: "src/server/api/douban",
    methods: ["GET"],
  },
  {
    route: "weread",
    handlerModule: "src/server/api/weread",
    methods: ["GET"],
  },
  {
    route: "git-projects",
    handlerModule: "src/server/api/git-projects",
    methods: ["GET", "OPTIONS"],
  },
  {
    route: "google-photos",
    handlerModule: "src/server/api/google-photos",
    methods: ["GET"],
  },
  {
    route: "photos-list",
    handlerModule: "src/server/api/photos-list",
    methods: ["GET"],
  },
  {
    route: "photos-upload",
    handlerModule: "src/server/api/photos-upload",
    methods: ["POST", "DELETE", "PATCH"],
  },
  {
    route: "netease-music",
    handlerModule: "src/server/api/netease-music",
    methods: ["GET"],
  },
  {
    route: "netease-auth",
    handlerModule: "src/server/api/netease-auth",
    methods: ["GET", "POST", "DELETE", "PATCH", "ALL"],
  },
];
