import('/preview.js').catch(e=>{
  document.querySelector('#status').textContent=String(e.message??e);
  window.rigInitError=String(e.message??e);
});
