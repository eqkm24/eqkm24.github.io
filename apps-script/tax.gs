/**
 * 마을 세금 시트 ↔ 김미루네 작업실 (선택 사항)
 * 지금 페이지는 공개 시트를 CSV로 '읽기만' 해서 이 스크립트가 없어도 동작합니다.
 * 아래가 필요한 경우에만 쓰세요.
 *   · 시트를 비공개로 바꾸고 싶을 때 (스크립트만 시트를 읽고, 페이지는 스크립트 주소만 앎)
 *   · 페이지에서 납부 기록을 바로 '추가'하고 싶을 때
 *
 * 설치: 시트 › 확장 프로그램 › Apps Script › 이 코드 붙여넣기 › 저장
 *       배포 › 새 배포 › 유형: 웹 앱 › 실행: 나 · 액세스: 모든 사용자 › 배포 › 웹 앱 URL 복사
 *       코드를 고치면 '배포 관리 › 수정 › 새 버전'으로 다시 배포해야 반영됩니다.
 */
const SHEET_NAME = '마을 세금';
const TOKEN = '여기에-아무도-모르는-긴-문자열';   // 추가(쓰기)할 때만 확인하는 비밀 값

// GET  웹앱URL           → 시트 전체를 JSON 으로 ({ rows: [[...], ...] })
function doGet() {
  const rows = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME).getDataRange().getDisplayValues();
  return ContentService.createTextOutput(JSON.stringify({ rows, at: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}

// POST 웹앱URL  body: {"token":"...","date":"2026-12-21","name":"미루","amount":10000}
//      → '날짜 · 이름 · 포인트' 표 아래에 한 줄 추가 (마을원별 합계는 시트 수식이 계산)
function doPost(e) {
  const body = JSON.parse(e.postData.contents || '{}');
  if (body.token !== TOKEN) return json({ ok: false, error: 'token' });
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const values = sh.getRange('A:A').getDisplayValues().map(r => r[0]);
  const head = values.indexOf('날짜');                       // 머리줄 위치
  let row = head + 2;
  while (row <= values.length && values[row - 1] !== '') row++; // 첫 빈 줄
  sh.getRange(row, 1, 1, 3).setValues([[body.date, body.name, Number(body.amount) || 0]]);
  return json({ ok: true, row });
}
const json = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
