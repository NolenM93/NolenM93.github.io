(function () {
  var FEATURED_ID = "featured-annie";
  var LIMITS = {
    name: { min: 2, max: 80 },
    business: { min: 2, max: 120 },
    website: { max: 200 },
    review: { min: 20, max: 1200 }
  };

  var listEl = document.getElementById("reviews-list");
  var form = document.getElementById("review-form");
  var statusEl = document.getElementById("review-form-status");
  var noticeEl = document.getElementById("reviews-config-notice");
  if (!listEl || !form) return;

  function config() {
    return window.NOLEN_REVIEWS_CONFIG || {};
  }

  function isPlaceholder(value) {
    var text = String(value || "").trim();
    return !text || text.indexOf("YOUR_") !== -1;
  }

  function isConfigured() {
    var cfg = config();
    return !isPlaceholder(cfg.SUPABASE_URL) && !isPlaceholder(cfg.SUPABASE_ANON_KEY);
  }

  function restBase() {
    return String(config().SUPABASE_URL || "").replace(/\/+$/, "") + "/rest/v1/reviews";
  }

  function headers(extra) {
    var key = String(config().SUPABASE_ANON_KEY || "").trim();
    var out = {
      apikey: key,
      Authorization: "Bearer " + key,
      Accept: "application/json"
    };
    if (extra) {
      Object.keys(extra).forEach(function (name) {
        out[name] = extra[name];
      });
    }
    return out;
  }

  function setStatus(message, kind) {
    if (!statusEl) return;
    statusEl.hidden = !message;
    statusEl.textContent = message || "";
    statusEl.classList.remove("is-error", "is-ok");
    if (kind) statusEl.classList.add(kind);
  }

  function starsLabel(rating) {
    var n = Number(rating);
    if (!n || n < 1 || n > 5) return "";
    return n + " out of 5 stars";
  }

  function renderStars(rating) {
    var n = Math.max(0, Math.min(5, Number(rating) || 0));
    var html = '<p class="review-stars" aria-label="' + starsLabel(n) + '">';
    for (var i = 1; i <= 5; i += 1) {
      html += '<span aria-hidden="true" class="' + (i <= n ? "is-on" : "") + '">★</span>';
    }
    html += "</p>";
    return html;
  }

  function safeUrl(value) {
    if (!value) return "";
    try {
      var url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    } catch (err) {
      return "";
    }
    return "";
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function reviewCard(review) {
    var website = safeUrl(review.website);
    var business = escapeHtml(review.business);
    var name = escapeHtml(review.name);
    var text = escapeHtml(review.review_text);
    var meta = business;
    if (website) {
      meta = '<a href="' + escapeHtml(website) + '" target="_blank" rel="noreferrer">' + business + "</a>";
    }
    var ratingHtml = review.rating ? renderStars(review.rating) : "";
    return (
      '<article class="review-card">' +
        ratingHtml +
        '<blockquote><p>"' + text + '"</p></blockquote>' +
        '<p class="review-by"><strong>' + name + "</strong><span>" + meta + "</span></p>" +
      "</article>"
    );
  }

  function featuredCard() {
    return (
      '<article class="review-card review-card-featured" id="' + FEATURED_ID + '">' +
        '<p class="review-kicker">Featured client</p>' +
        '<blockquote><p>"I cannot thank you enough Nolen and honestly, there is a sense of peace that has been brought upon me! Not worrying!"</p></blockquote>' +
        '<p class="review-by"><strong>Annie</strong><span>Owner, <a href="https://annies-list.com" target="_blank" rel="noreferrer">Annie\'s List Florida Keys</a></span></p>' +
        '<p class="review-more"><a href="case-studies/annies-list-florida-keys/">Read the case study</a></p>' +
      "</article>"
    );
  }

  function renderReviews(rows) {
    var extra = (rows || []).filter(function (row) {
      return row && row.review_text && row.name;
    });
    var html = featuredCard();
    extra.forEach(function (row) {
      html += reviewCard(row);
    });
    listEl.innerHTML = html;
  }

  function loadApproved() {
    renderReviews([]);
    if (!isConfigured()) {
      if (noticeEl) {
        noticeEl.hidden = false;
        noticeEl.textContent = "Approved client reviews will appear here once the reviews connection is configured. Annie's featured note is already shown.";
      }
      return;
    }
    if (noticeEl) noticeEl.hidden = true;

    var url = restBase() +
      "?approved=eq.true&select=id,name,business,website,rating,review_text,created_at&order=created_at.desc";

    fetch(url, { headers: headers() })
      .then(function (res) {
        if (!res.ok) throw new Error("Could not load reviews");
        return res.json();
      })
      .then(function (rows) {
        renderReviews(Array.isArray(rows) ? rows : []);
      })
      .catch(function () {
        renderReviews([]);
        if (noticeEl) {
          noticeEl.hidden = false;
          noticeEl.textContent = "Approved reviews could not be loaded right now. Annie's featured note is still shown below.";
        }
      });
  }

  function fieldValue(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || "").trim() : "";
  }

  function selectedRating() {
    var checked = form.querySelector('input[name="rating"]:checked');
    return checked ? Number(checked.value) : 0;
  }

  function validate() {
    var name = fieldValue("review-name");
    var business = fieldValue("review-business");
    var website = fieldValue("review-website");
    var review = fieldValue("review-text");
    var rating = selectedRating();
    var consent = document.getElementById("review-consent");

    if (name.length < LIMITS.name.min || name.length > LIMITS.name.max) {
      return { message: "Please enter your name, using 2 to 80 characters.", field: "review-name" };
    }
    if (business.length < LIMITS.business.min || business.length > LIMITS.business.max) {
      return { message: "Please enter your business name, using 2 to 120 characters.", field: "review-business" };
    }
    if (website) {
      if (website.length > LIMITS.website.max) {
        return { message: "Please keep the website under 200 characters.", field: "review-website" };
      }
      if (!safeUrl(website.indexOf("http") === 0 ? website : "https://" + website)) {
        return { message: "Please enter a valid website, or leave that field blank.", field: "review-website" };
      }
    }
    if (rating < 1 || rating > 5) {
      return { message: "Please choose a star rating from 1 to 5.", field: "rating" };
    }
    if (review.length < LIMITS.review.min || review.length > LIMITS.review.max) {
      return { message: "Please write a review between 20 and 1200 characters.", field: "review-text" };
    }
    if (!consent || !consent.checked) {
      return { message: "Please confirm that this review may be shown publicly.", field: "review-consent" };
    }
    return null;
  }

  function focusField(field) {
    if (!field) return;
    if (field === "rating") {
      var firstRating = form.querySelector('input[name="rating"]');
      if (firstRating) firstRating.focus();
      return;
    }
    var el = document.getElementById(field);
    if (el) el.focus();
  }

  function normalizeWebsite(value) {
    if (!value) return null;
    if (value.indexOf("http://") === 0 || value.indexOf("https://") === 0) return value;
    return "https://" + value;
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    setStatus("", "");

    var honey = fieldValue("review-company-url");
    if (honey) {
      setStatus("Thank you. Your review was received and will appear here after I approve it.", "is-ok");
      form.reset();
      return;
    }

    var error = validate();
    if (error) {
      setStatus(error.message, "is-error");
      focusField(error.field);
      return;
    }

    if (!isConfigured()) {
      setStatus("Review submissions are not connected yet. Annie's featured note above is already approved. If you worked with me and want to leave a review, email nolenmillington9@gmail.com.", "is-ok");
      return;
    }

    var payload = {
      name: fieldValue("review-name"),
      business: fieldValue("review-business"),
      website: normalizeWebsite(fieldValue("review-website")),
      rating: selectedRating(),
      review_text: fieldValue("review-text"),
      consent_public: true
    };

    var submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    fetch(restBase(), {
      method: "POST",
      headers: headers({
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      }),
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        if (!res.ok) throw new Error("Submit failed");
        form.reset();
        setStatus("Thank you. Your review was received and will appear here after I approve it.", "is-ok");
      })
      .catch(function () {
        setStatus("The review could not be sent right now. Please try again later, or email nolenmillington9@gmail.com.", "is-error");
      })
      .then(function () {
        if (submitBtn) submitBtn.disabled = false;
      });
  });

  loadApproved();
})();
