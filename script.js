/**
 * チーム名生成ロジックをまとめたスクリプト。
 * Fetch API で Vercel 側のプロキシエンドポイント（/api/team-names）を呼び出し、
 * そこから OpenAI API (gpt-4o-mini) にリクエストを転送する想定です。
 * API キーは Vercel の環境変数に設定し、クライアントコードには一切含めません。
 */

const form = document.getElementById('team-form');
const regenerateButton = document.getElementById('regenerate');
const resultsContainer = document.getElementById('results-content');
const template = document.getElementById('team-template');

// 直近のリクエスト設定を保存して「再生成」から再利用します。
let lastPayload = null;

// OpenAI の Responses API を叩くためのプロキシエンドポイント。
// vercel.json の rewrites 設定で https://api.openai.com/v1/responses に転送されます。
const API_ENDPOINT = '/api/team-names';

// 連打防止と状態共有用の小さなユーティリティ
const uiState = {
  loading: false,
};

/**
 * 指定したメッセージをプレースホルダーとして表示するヘルパー関数。
 * @param {string} message - 表示するテキスト
 */
function renderPlaceholder(message) {
  resultsContainer.innerHTML = '';
  const paragraph = document.createElement('p');
  paragraph.className = 'placeholder';
  paragraph.textContent = message;
  resultsContainer.append(paragraph);
}

/**
 * ローディング表示を管理します。
 * @param {boolean} show - true で表示、false で非表示
 */
function setLoading(show) {
  uiState.loading = show;
  if (show) {
    resultsContainer.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'loading';
    loading.textContent = 'AIが考え中…';
    resultsContainer.append(loading);
  }

  form.querySelectorAll("select, input, button[type='submit']").forEach((element) => {
    element.disabled = show;
  });

  regenerateButton.disabled = show ? true : !lastPayload;
}

/**
 * エラーメッセージを表示するヘルパー関数。
 * @param {string} message - エラーテキスト
 */
function renderError(message) {
  resultsContainer.innerHTML = '';
  const paragraph = document.createElement('p');
  paragraph.className = 'error-message';
  paragraph.textContent = message;
  resultsContainer.append(paragraph);
}

/**
 * 生成されたチーム名を整形して表示します。
 * @param {string[]} teamNames - チーム名の配列
 */
function renderTeamNames(teamNames) {
  resultsContainer.innerHTML = '';
  const clone = template.content.cloneNode(true);
  const list = clone.querySelector('.team-list');
  teamNames.forEach((name) => {
    const item = document.createElement('li');
    item.textContent = name;
    list.append(item);
  });
  resultsContainer.append(clone);
}

/**
 * OpenAI Responses API へ送るメッセージ本文を作成します。
 * @param {object} formValues - フォーム入力値
 * @returns {object} - API に渡す JSON ボディ
 */
function buildRequestBody(formValues) {
  const { tone, style, count } = formValues;

  const userPrompt = `雰囲気:${tone}\nスタイル:${style}\n個数:${count}\nチーム名を文字列配列JSON形式で出力してください。`;

  return {
    model: 'gpt-4o-mini',
    input: [
      {
        role: 'system',
        content: [
          {
            type: 'text',
            text: 'あなたはチーム名ジェネレーターです。',
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: userPrompt,
          },
        ],
      },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'team_names_response',
        schema: {
          type: 'object',
          properties: {
            names: {
              type: 'array',
              items: { type: 'string' },
              minItems: 1,
              maxItems: 5,
            },
          },
          required: ['names'],
          additionalProperties: false,
        },
      },
    },
  };
}

/**
 * レスポンスデータからチーム名配列を抽出します。
 * OpenAI Responses API の仕様に合わせてパースします。
 * @param {any} data - OpenAI API のレスポンス
 * @returns {string[]} - チーム名配列
 */
function parseTeamNames(data) {
  // response_format を指定しているので JSON テキストを受け取りやすくなっています。
  const textOutput = data?.output?.[0]?.content?.[0]?.text;
  if (typeof textOutput !== 'string') {
    throw new Error('AIの応答形式が想定外です。');
  }

  let parsed;
  try {
    parsed = JSON.parse(textOutput);
  } catch (error) {
    console.error('JSON parse error', error, textOutput);
    throw new Error('AIの出力をJSONとして読み取れませんでした。');
  }

  const teamNames = parsed?.names ?? parsed;
  if (!Array.isArray(teamNames)) {
    throw new Error('AIの応答にチーム名が含まれていません。');
  }

  return teamNames;
}

/**
 * フォームの入力値を取得し整形します。
 * @returns {{tone: string, style: string, count: number}}
 */
function readFormValues() {
  const tone = form.tone.value;
  const style = form.style.value;
  const count = Number.parseInt(form.count.value, 10);

  if (Number.isNaN(count) || count < 1 || count > 5) {
    throw new Error('名前の個数は1〜5の範囲で指定してください。');
  }

  return { tone, style, count };
}

/**
 * OpenAI API を呼び出してチーム名を生成します。
 * @param {object} payload - buildRequestBody が生成したボディ
 */
async function requestTeamNames(payload) {
  const response = await fetch(API_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Authorization ヘッダーは Vercel のサーバーレス機能側で付与します。
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`APIリクエストに失敗しました: ${response.status} ${errorText}`);
  }

  return response.json();
}

/**
 * 現在のフォーム入力値で生成処理を実行します。
 */
async function generate() {
  try {
    const formValues = readFormValues();
    const payload = buildRequestBody(formValues);
    lastPayload = payload;

    setLoading(true);
    const data = await requestTeamNames(payload);
    const teamNames = parseTeamNames(data);

    renderTeamNames(teamNames);
  } catch (error) {
    console.error(error);
    renderError(error.message || '不明なエラーが発生しました。');
  } finally {
    setLoading(false);
    // 再生成は最後のペイロードが存在するときのみ有効化
    regenerateButton.disabled = !lastPayload;
  }
}

/**
 * 前回のペイロードで再度生成を行います。
 */
async function regenerate() {
  if (!lastPayload) {
    renderPlaceholder('まずは設定を入力して生成してください。');
    return;
  }

  try {
    setLoading(true);
    const data = await requestTeamNames(lastPayload);
    const teamNames = parseTeamNames(data);
    renderTeamNames(teamNames);
  } catch (error) {
    console.error(error);
    renderError(error.message || '再生成に失敗しました。');
  } finally {
    setLoading(false);
  }
}

// フォーム送信時のイベントハンドラー
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (uiState.loading) {
    return;
  }
  generate();
});

// 再生成ボタンのクリックイベント
regenerateButton.addEventListener('click', () => {
  if (uiState.loading) {
    return;
  }
  regenerate();
});

// 初期表示のプレースホルダー
renderPlaceholder('まだ生成していません。設定を入力して「生成」を押してください。');
