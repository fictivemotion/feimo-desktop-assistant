'use strict';
const { verifyUnpacked } = require('./native-resources.cjs');
const pkg = require('../package.json');

module.exports = async ({ appOutDir }) => {
  verifyUnpacked(appOutDir, pkg.build.win.executableName + '.exe');
  console.log('Verified packaged x64 executable, 11 native components, licenses, application archive and 6 native dependencies.');
};
