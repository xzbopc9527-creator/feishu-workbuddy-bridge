#!/usr/bin/env node
'use strict';
const http = require('http');
const GATEWAY_HOST = process.env.GATEWAY_HOST || '127.0.0.1';
var GATEWAY_PORT = parseInt(process.env.GATEWAY_PORT) || 0;
const msg = process.argv[2] || '你好';

function post(host, port, path, body, hd) {
  hd = hd || {};
  return new Promise(function(resolve) {
    var data = JSON.stringify(body);
    var req = http.request({
      hostname: host, port: port, path: path, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        'Accept': 'application/json, text/event-stream'
      }
    }, function(res) {
      var buf = '';
      res.on('data', function(c) { buf += c; });
      res.on('end', function() {
        var ct = res.headers['content-type'] || '';
        if (ct.indexOf('event-stream') >= 0) {
          var text = '';
          buf.split('\n').forEach(function(l) {
            if (l.indexOf('data: ') === 0) {
              try {
                var p = JSON.parse(l.slice(6));
                if (p.params && p.params.update && p.params.update.sessionUpdate === 'agent_message_chunk' &&
                    p.params.update.content && p.params.update.content.type === 'text' &&
                    p.params.update.content.text) {
                  text += p.params.update.content.text;
                }
              } catch(e) {}
            }
          });
          resolve(text || buf);
        } else {
          try { resolve(JSON.parse(buf)); } catch(e) { resolve({raw: buf}); }
        }
      });
    });
    req.on('error', function(e) { resolve({error: e.message}); });
    Object.keys(hd).forEach(function(k) { req.setHeader(k, hd[k]); });
    req.write(data);
    req.end();
  });
}

// Discover ACP port: try configured port first, then scan 62000-65000
async function findAcpPort() {
  var candidates = [];
  if (GATEWAY_PORT > 0) candidates.push(GATEWAY_PORT);
  for (var p = 62000; p <= 65000; p++) {
    if (p !== GATEWAY_PORT) candidates.push(p);
  }

  for (var i = 0; i < candidates.length; i++) {
    var port = candidates[i];
    var c = await post(GATEWAY_HOST, port, '/api/v1/acp/connect', {
      minProtocol: 1, maxProtocol: 1,
      client: {id: 'caller', version: '1', platform: 'win32', mode: 'backend'},
      role: 'operator'
    });
    if (c && c.connectionId) {
      GATEWAY_PORT = port;
      process.env.GATEWAY_PORT = String(port);
      return { connectionId: c.connectionId, sessionToken: c.sessionToken };
    }
  }
  return null;
}

async function main() {
  try {
    var c = await findAcpPort();
    if (!c) { process.exit(1); return; }

    var h = {
      'acp-connection-id': c.connectionId,
      'acp-session-token': c.sessionToken
    };

    await post(GATEWAY_HOST, GATEWAY_PORT, '/api/v1/acp', {jsonrpc: '2.0', id: '1', method: 'initialize', params: {protocolVersion: 1}}, h);

    var ns = await post(GATEWAY_HOST, GATEWAY_PORT, '/api/v1/acp', {jsonrpc: '2.0', id: '2', method: 'session/new', params: {cwd: process.env.WORKBUDDY_CWD || require('os').homedir(), mcpServers: []}}, h);
    var raw = typeof ns === 'string' ? ns : (ns.raw || '');
    var sid = null;
    var m = raw.match(/"sessionId":"([^"]+)"/);
    if (m) sid = m[1];
    if (!sid) { process.exit(1); return; }

    var reply = await post(GATEWAY_HOST, GATEWAY_PORT, '/api/v1/acp', {
      jsonrpc: '2.0', id: '3',
      method: 'session/prompt',
      params: {sessionId: sid, prompt: [{type: 'text', text: msg}]}
    }, h);

    var result = (typeof reply === 'string' && reply) ? reply.trim() : '(处理完成)';
    console.log(result);
  } catch(e) {
    process.exit(1);
  }
}

main();
