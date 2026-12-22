// @ts-check

"use strict";

const notimpl = () => {
  throw new Error("Stub not implemented");
};

module.exports = {
  "access": notimpl,
  "accessSync": notimpl,
  "constants": {
    "O_NONBLOCK": 0,
    "O_RDONLY": 0
  },
  "readFile": notimpl,
  "readFileSync": notimpl
};
