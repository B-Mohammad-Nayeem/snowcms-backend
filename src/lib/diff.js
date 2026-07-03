export function getDiff(oldStr, newStr) {
  const oldLines = (oldStr || '').split('\n');
  const newLines = (newStr || '').split('\n');
  
  const dp = Array(oldLines.length + 1).fill(null).map(() => Array(newLines.length + 1).fill(0));
  
  for (let i = 1; i <= oldLines.length; i++) {
    for (let j = 1; j <= newLines.length; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  
  const diff = [];
  let i = oldLines.length;
  let j = newLines.length;
  
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      diff.unshift({ type: 'unchanged', value: oldLines[i - 1], leftNum: i, rightNum: j });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      diff.unshift({ type: 'added', value: newLines[j - 1], rightNum: j });
      j--;
    } else {
      diff.unshift({ type: 'removed', value: oldLines[i - 1], leftNum: i });
      i--;
    }
  }
  
  return diff;
}

export function getSideBySideDiff(oldStr, newStr) {
  const diff = getDiff(oldStr, newStr);
  const aligned = [];
  
  let tempRemoved = [];
  let tempAdded = [];
  
  const flushTemp = () => {
    const maxLen = Math.max(tempRemoved.length, tempAdded.length);
    for (let k = 0; k < maxLen; k++) {
      const left = tempRemoved[k] 
        ? { type: 'removed', value: tempRemoved[k].value, num: tempRemoved[k].leftNum } 
        : { type: 'empty' };
      const right = tempAdded[k] 
        ? { type: 'added', value: tempAdded[k].value, num: tempAdded[k].rightNum } 
        : { type: 'empty' };
      aligned.push({ left, right });
    }
    tempRemoved = [];
    tempAdded = [];
  };
  
  for (const item of diff) {
    if (item.type === 'unchanged') {
      flushTemp();
      aligned.push({
        left: { type: 'unchanged', value: item.value, num: item.leftNum },
        right: { type: 'unchanged', value: item.value, num: item.rightNum }
      });
    } else if (item.type === 'removed') {
      tempRemoved.push(item);
    } else if (item.type === 'added') {
      tempAdded.push(item);
    }
  }
  flushTemp();
  
  return aligned;
}
