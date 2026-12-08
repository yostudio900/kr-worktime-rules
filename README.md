# kr-worktime-rules

근로기준법의 근로시간 규칙으로 출퇴근 기록을 점검하는 작은 자바스크립트 라이브러리입니다. 의존성이 없습니다.

A small, dependency-free JavaScript library that checks shift records against the working-hours rules of the Korean Labor Standards Act (근로기준법).

## 점검 항목

| 항목 | 근거 | 내용 |
| --- | --- | --- |
| 주 52시간 | 제50조, 제53조 | 1일 8시간, 1주 40시간 초과분을 연장근로로 계산하고, 휴일 포함 1주 12시간 초과 시 표시 |
| 휴게시간 | 제54조 | 근로 4시간에 30분, 8시간에 1시간 이상 휴게가 없으면 표시 |
| 가산 대상 시간 | 제56조 | 연장근로, 야간근로(22시~06시), 휴일근로 8시간 이내와 초과분을 나눠 집계 |
| 연속휴식 | 제51조의2, 제59조 | 옵션으로 근무 사이 휴식이 기준(예: 11시간) 미만이면 표시 |

## 사용법

```js
const { analyzeWeek } = require('kr-worktime-rules');

const lunch = [{ start: '12:00', end: '13:00' }];
const result = analyzeWeek(
  [
    { date: '2026-12-07', start: '09:00', end: '21:00', breaks: lunch },
    { date: '2026-12-08', start: '09:00', end: '18:00', breaks: lunch },
    { date: '2026-12-12', start: '10:00', end: '15:00', breaks: lunch, holiday: true },
  ],
  { minRestHours: 11 },
);

console.log(result.totalMinutes / 60);    // 실근로시간
console.log(result.overtimeMinutes / 60); // 연장근로시간 (한도 점검용)
console.log(result.premium);              // 가산 대상 시간 (분)
console.log(result.violations);           // 위반 항목
```

- 종료 시각이 시작 시각보다 이르면 다음 날 종료로 봅니다.
- 휴일근로는 1주 연장근로 한도에 포함하고, 가산은 휴일근로 기준으로만 집계합니다(연장 가산과 중복하지 않음).

## 테스트

```sh
npm test
```

## 주의

- 법률 자문이 아닙니다. 실제 적용 전 노무 전문가와 확인하세요.
- 상시 4명 이하 사업장은 근로시간 한도와 가산임금 규정이 적용되지 않습니다. 휴게(제54조)는 적용됩니다.
- 선택적 근로시간제, 탄력적 근로시간제의 정산기간 단위 계산과 주휴수당은 아직 지원하지 않습니다.

## License

MIT
